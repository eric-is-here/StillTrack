use crate::*;
use std::io::{Read, BufReader as FileReader};
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use std::{process::Stdio, path::Path as FsPath};

pub fn command(tool: &str) -> Command {
    let bundled = std::env::current_exe().unwrap().with_file_name(format!("{tool}{}", std::env::consts::EXE_SUFFIX));
    let mut cmd = if bundled.is_file() {Command::new(bundled)} else {Command::new(tool)};
    cmd.kill_on_drop(true).stdin(Stdio::null());
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    cmd
}

pub async fn run(cmd:&mut Command) -> Result<Vec<u8>> {
    let result = cmd.output().await.with_context(||format!("Cannot run {:?}",cmd.as_std().get_program()))?;
    ensure!(result.status.success(),"{}",String::from_utf8_lossy(&result.stderr).lines().rev().take(5).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join(" "));
    Ok(result.stdout)
}

pub async fn probe(file:&FsPath)->Result<Value>{
    let data = run(command("ffprobe").args(["-v","error","-protocol_whitelist","file,pipe","-format_whitelist","mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,flac,mp3,wav","-select_streams","a","-show_entries","stream=index,channels,sample_rate,duration:stream_tags=language:format=duration","-of","json"]).arg(file)).await?;
    let info:Value=serde_json::from_slice(&data)?;
    ensure!(info["streams"][0]["index"].is_number(),"No audio stream found. Choose a file containing audio.");
    Ok(info)
}

pub async fn decode(input:&FsPath,output:&FsPath,stream:usize,raw:bool)->Result<()> {
    let mut cmd=command("ffmpeg");
    cmd.args(["-v","error","-y","-xerror","-protocol_whitelist","file,pipe","-format_whitelist","mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,flac,mp3,wav,ogg","-i"]).arg(input)
        .args(["-map",&format!("0:a:{stream}"),"-map_metadata","-1","-ar","44100","-ac","2","-c:a","pcm_f32le"]);
    if raw {cmd.args(["-f","f32le"]);} else {cmd.args(["-rf64","auto"]);}
    run(cmd.arg(output)).await?;
    ensure!(output.metadata()?.len()>128,"No playable audio found");
    Ok(())
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Stem {pub name:String, pub peaks:Vec<u8>, pub presence:String}

struct Analysis {peak:f32, windows:Vec<f64>, frames:u64, bars:Vec<f32>}
fn analyze(path:&FsPath)->Result<Analysis> {
    let mut file=FileReader::new(std::fs::File::open(path)?);
    let bytes=file.get_ref().metadata()?.len();
    ensure!(bytes>0 && bytes%8==0,"Incomplete stem audio");
    let mut buffer=vec![0u8;4410*8];
    let mut windows=Vec::new();
    let mut bars=vec![0f32;2048];
    let mut peak=0.0f32;
    for offset in (0..bytes).step_by(buffer.len()) {
        let count=(bytes-offset).min(buffer.len() as u64) as usize;
        file.read_exact(&mut buffer[..count])?;
        let mut energy=0.;
        for (i,word) in buffer[..count].chunks_exact(4).enumerate(){
            let sample=f32::from_le_bytes(word.try_into()?).abs();
            ensure!(sample.is_finite(),"Invalid sample in audio");
            let bin=((offset+i as u64*4)*bars.len() as u64/bytes) as usize;
            bars[bin]=bars[bin].max(sample);
            peak=peak.max(sample);
            energy+=f64::from(sample).powi(2);
        }
        windows.push(energy/(count/4) as f64);
    }
    Ok(Analysis{peak,windows,frames:bytes/8,bars})
}

fn presence(windows:&[f64], reference:&[f64])->String {
    let relative=windows.iter().sum::<f64>()/reference.iter().sum::<f64>().max(1e-10);
    let active=windows.iter().zip(reference).filter(|(e,total)| **e>1e-7 && **e>**total*0.008).count();
    if relative<0.002 || active==0 {"Low activity"}
    else if relative>=0.009 && active*20>=windows.len(){"Likely present"}
    else {"Uncertain"}.into()
}

pub async fn finish(folder:&FsPath,names:&[&str],auto:bool)->Result<(Vec<Stem>,u64)>{
    let mut results=Vec::new();
    let mut peak=1f32;
    let mut reference=Vec::new();
    let mut frames=0;
    for name in names {
        let path=folder.join(format!("{}.raw",name.to_lowercase()));
        let source=path.clone();
        let stats=tokio::task::spawn_blocking(move||analyze(&source)).await??;
        if reference.is_empty(){frames=stats.frames;reference.resize(stats.windows.len(),0.0)}
        ensure!(frames==stats.frames,"The server returned stems of different lengths");
        for (total,e) in reference.iter_mut().zip(&stats.windows){*total+=e;}
        peak=peak.max(stats.peak);
        results.push((name,path,stats));
    }
    let mut stems=Vec::new();
    for (name,path,mut stats) in results {
        let label=presence(&stats.windows,&reference);
        if auto && label=="Low activity" { fs::remove_file(path).await?; continue; }
        let mut sorted=stats.bars.clone();
        sorted.sort_unstable_by(f32::total_cmp);
        let scale=sorted[2027].max(0.0001);
        let peaks=stats.bars.drain(..).map(|bar| (255.*(bar/scale).powf(0.7)) as u8).collect();
        let dest=folder.join(format!("{name}.wav"));
        run(command("ffmpeg").args(["-v","error","-y","-f","f32le","-ar","44100","-ac","2","-i"]).arg(&path)
            .args(["-af",&format!("volume={}",1./peak),"-c:a","pcm_s24le","-rf64","auto"]).arg(dest)).await?;
        fs::remove_file(path).await?;
        stems.push(Stem{name:name.to_string(),peaks,presence:label});
    }
    Ok((stems,frames))
}

#[derive(Deserialize)]
pub struct Slice {start:Option<u64>,frames:Option<u64>}

pub async fn download(State(app):State<App>,axum::extract::Path((id,name)):axum::extract::Path<(String,String)>,Query(slice):Query<Slice>)->Api<Response>{
    let song=app.project(&id)?;
    let dir=app.root.join(id);
    let (mime,body)=if name=="all" {
        let (write,read)=tokio::io::duplex(262144);
        tokio::task::spawn_blocking(move||->Result<()>{
            let mut zip=zip::ZipWriter::new_stream(tokio_util::io::SyncIoBridge::new(write));
            for stem in song.stems {
                let mut file=std::fs::File::open(dir.join(format!("{}.wav",stem.name)))?;
                let options=zip::write::SimpleFileOptions::default().large_file(file.metadata()?.len()>=u32::MAX as u64);
                zip.start_file(format!("{} - {}.wav",song.title,stem.name),options)?;
                std::io::copy(&mut file,&mut zip)?;
            }
            zip.finish()?;
            Ok(())
        });
        ("application/zip",Body::from_stream(ReaderStream::new(read)))
    }else{
        if !song.stems.iter().any(|s|s.name==name){return Err(anyhow!("Unknown stem").into())}
        let mut file=fs::File::open(dir.join(format!("{name}.wav"))).await?;
        if let Some(start)=slice.start {
            // FFmpeg places the interleaved PCM payload last, including for RF64.
            let header=file.metadata().await?.len().checked_sub(song.frames*6).context("Truncated audio")?;
            file.seek(std::io::SeekFrom::Start(header+start.min(song.frames)*6)).await?;
            ("application/octet-stream",Body::from_stream(ReaderStream::new(file.take(slice.frames.unwrap_or(441000).min(44100*30)*6))))
        } else {("audio/wav",Body::from_stream(ReaderStream::new(file)))}
    };
    Ok(([(header::CONTENT_TYPE,mime)],body).into_response())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn activity(){
        assert_eq!(presence(&[0.;20],&[0.;20]),"Low activity");
        assert_eq!(presence(&[0.001;20],&[1.;20]),"Low activity");
        assert_eq!(presence(&[0.1;20],&[1.;20]),"Likely present");
        let mut sparse=[0.;100]; sparse[2]=0.5;
        assert_eq!(presence(&sparse,&[1.;100]),"Uncertain");
    }
}

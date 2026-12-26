use crate::*;
use std::{process::Stdio, time::Duration, path::Path as FsPath};
use tokio::io::BufReader;
use tokio::io::AsyncBufReadExt;
use base64::{engine::general_purpose::STANDARD, Engine as _};
const PY:&str=include_str!("../worker.py");
const RELEASE:&str=include_str!("../release/commands.txt");
fn py(root:&FsPath)->PathBuf{root.join("runtime/Scripts/python.exe")}
pub fn cached(root:&FsPath,mode:&str)->bool{let hashes:&[&str]=match mode{"6"=>&["5c90dfd2"],"hifi"=>&["f7e0c4bc","d12395a8","92cfc3b6","04573f0d","75fc33f5"],_=>&["f7e0c4bc","d12395a8","92cfc3b6","04573f0d"]};hashes.iter().all(|x|{let prefix=*x;std::fs::read_dir(root).is_ok_and(|d|d.filter_map(Result::ok).any(|f|f.file_name().to_string_lossy().starts_with(prefix)))} )}
fn remote_url(s:&str)->Result<reqwest::Url>{let u=reqwest::Url::parse(s.trim())?;ensure!(matches!(u.scheme(),"https"|"http")&&u.host_str().is_some()&&u.username().is_empty()&&u.password().is_none(),"Enter a valid HTTP or HTTPS server URL without credentials");Ok(u)}
pub async fn local(app:&App,job:&Job,dir:&FsPath)->Result<()>{let root=&app.root;let marker=root.join("runtime/ready");if !marker.exists(){
 let available=fs2::available_space(root)?;
 ensure!(available>5_000_000_000,"Free at least 5 GB to install the local AI runtime");
 app.report("Preparing the local audio engine",5);
 let runtime_dir=root.join("runtime");
 if !py(root).is_file(){
  let mut v=Command::new("uv");
  v.args(["venv","--python","3.12"]);
  if runtime_dir.exists(){v.arg("--clear");}
  v.arg(&runtime_dir);
  run(&mut v).await?;
 }
 let mut c=Command::new("uv");
 c.args(["pip","install","--python"]).arg(py(root)).arg("--index").arg("https://download.pytorch.org/whl/cu128").args(["torch==2.8.0","torchaudio==2.8.0","demucs==4.0.1","soundfile==0.14.0","numpy==2.3.3"]);
 let mut ch=c.stdout(Stdio::null()).stderr(Stdio::piped()).kill_on_drop(true).spawn()?;
 let stderr=ch.stderr.take().unwrap();
 let mut lines=BufReader::new(stderr).lines();
 let mut step=6u8;
 while let Some(line)=lines.next_line().await?{
  if line.to_lowercase().contains("downloading torch")||line.to_lowercase().contains("downloading torchaudio"){
   step=(step+1).min(10);
   app.report("Downloading the local audio engine",step);
  }
 }
 ensure!(ch.wait().await?.success(),"Could not install the local audio engine");
 let check=Command::new(py(root)).args(["-c","import torch, demucs, soundfile"]).output().await?;
 ensure!(check.status.success(),"The installed audio engine did not load successfully");
 fs::write(&marker,"1").await?;
}
let worker=root.join("runtime/worker.py");if !worker.exists(){fs::write(&worker,PY).await?}let mut child=Command::new(py(root)).arg(&worker).arg(dir).arg(&job.mode).arg(if job.cpu{"cpu"}else{"auto"}).env("TORCH_HOME",root.join("torch")).stdout(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true).spawn()?;let mut lines=BufReader::new(child.stdout.take().unwrap()).lines();while let Some(line)=lines.next_line().await?{if let Ok(value)=serde_json::from_str::<Value>(&line){if value["percent"].as_u64()==Some(8)&&!cached(&root.join("torch/hub/checkpoints"),&job.mode){app.report(if job.mode=="6"{"Downloading 6-stem model"}else{"Downloading separation models"},5)}else{app.update(value)}}}ensure!(child.wait().await?.success(),"Separation failed. Check GPU memory or try CPU processing");Ok(())}
pub async fn test(State(app):State<App>,Json(data):Json<Value>)->std::result::Result<Json<Value>,String>{let server=data["server"].as_str().unwrap_or_default().trim();let url=remote_url(server).map_err(|e|e.to_string())?;let token=data["apiKey"].as_str().filter(|x|!x.is_empty()).map(str::to_owned);if let Some(value)=token.as_deref(){keyring::Entry::new("StillTrack",&format!("remote:{server}")).and_then(|entry|entry.set_password(value)).map_err(|e|e.to_string())?;}let endpoint=url.join("models").map_err(|e|e.to_string())?;let mut request=reqwest::Client::new().get(endpoint).timeout(Duration::from_secs(12));if let Some(value)=token.as_deref(){request=request.bearer_auth(value)}let response=request.send().await.map_err(|e|e.to_string())?;let status=response.status();let body=response.text().await.map_err(|e|e.to_string())?;if !status.is_success(){return Err(format!("Server returned {status}: {}",body.trim().chars().take(240).collect::<String>()))}app.db.lock().unwrap().execute("UPDATE settings SET data=?",[json!({"engine":"remote","server":server,"model":data["model"].as_str().unwrap_or_default()}).to_string()]).map_err(|e|e.to_string())?;Ok(Json(json!({"ok":true,"message":"Connected to the model server"})))}
#[derive(Deserialize)]pub struct Settings{engine:String,cpu:bool,server:String,model:String,api_key:Option<String>}
pub async fn settings(State(app):State<App>,Json(s):Json<Settings>)->std::result::Result<StatusCode,String>{if s.engine!="local"&&s.engine!="remote"{return Err("Invalid engine".into())}if s.engine=="remote"{remote_url(&s.server).map_err(|e|e.to_string())?;}if let Some(k)=s.api_key.filter(|x|!x.is_empty()){keyring::Entry::new("StillTrack",&format!("remote:{}",s.server)).and_then(|entry|entry.set_password(&k)).map_err(|e|e.to_string())?;}app.db.lock().unwrap().execute("UPDATE settings SET data=?",[json!({"engine":s.engine,"cpu":s.cpu,"server":s.server,"model":s.model}).to_string()]).map_err(|e|e.to_string())?;Ok(StatusCode::NO_CONTENT)}
pub async fn astra(app:&App,job:&Job,dir:&FsPath)->Result<()>{let base=remote_url(&job.server)?;let token=keyring::Entry::new("StillTrack",&format!("remote:{}",job.server))?.get_password().context("Save the API key before using Astra")?;let bytes=fs::read(dir.join("mix.wav")).await?;let audio=format!("data:audio/wav;base64,{}",STANDARD.encode(bytes));app.report("Asking Astra to analyze the recording",3);let body=json!({"model":job.model,"input":[{"role":"user","content":[{"type":"input_text","text":"Analyze this music recording and identify active vocals, drums, bass, guitar, piano, and other instruments. Return concise JSON."},{"type":"input_file","filename":"audio.wav","file_data":audio}]}],"temperature":0});let response=reqwest::Client::new().post(base.join("responses")?).bearer_auth(token).json(&body).timeout(Duration::from_secs(180)).send().await?;let status=response.status();let text=response.text().await?;ensure!(status.is_success(),"Astra returned {status}: {}",text.trim().chars().take(300).collect::<String>());app.report("Astra analysis complete, separating stems locally",8);local(app,job,dir).await}
pub async fn remote(app:&App,job:&Job,dir:&FsPath,names:&[&str])->Result<()>{if job.model.to_ascii_lowercase().contains("astra"){return astra(app,job,dir).await}let base=remote_url(&job.server)?;let client=reqwest::Client::builder().https_only(base.scheme()=="https").connect_timeout(Duration::from_secs(8)).timeout(Duration::from_secs(1800)).build()?;let token=keyring::Entry::new("StillTrack",&format!("remote:{}",job.server))?.get_password().ok();app.report("Sending audio to your server",3);let form=reqwest::multipart::Form::new().text("mode",job.mode.clone()).text("model",job.model.clone()).file("audio",dir.join("mix.wav")).await?;let mut request=client.post(base.join("v1/jobs")?).multipart(form);if let Some(t)=token.as_ref(){request=request.bearer_auth(t)}let created:Value=request.send().await?.error_for_status()?.json().await?;let id=created["id"].as_str().context("Server did not return a job id")?;let mut done=false;for i in 0..1800{tokio::time::sleep(Duration::from_secs(1)).await;let mut q=client.get(base.join(&format!("v1/jobs/{id}"))?);if let Some(t)=token.as_ref(){q=q.bearer_auth(t)}let r:Value=q.send().await?.error_for_status()?.json().await?;match r["status"].as_str().unwrap_or(""){"failed"=>return Err(anyhow!("Remote separation failed: {}",r["error"].as_str().unwrap_or("No details"))),"completed"=>{done=true;break},_=>app.update(json!({"percent":5+(i/12).min(78),"message":r["message"].as_str().unwrap_or("Separating tracks remotely")}))}}ensure!(done,"Remote processing timed out");for name in names{let mut q=client.get(base.join(&format!("v1/jobs/{id}/stems/{name}"))?);if let Some(t)=token.as_ref(){q=q.bearer_auth(t)}let mut r=q.send().await?.error_for_status()?;let mut f=fs::File::create(dir.join(format!("{}.raw",name.to_lowercase()))).await?;while let Some(chunk)=r.chunk().await?{f.write_all(&chunk).await?;}}Ok(())}

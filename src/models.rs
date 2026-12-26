use crate::{Engine, Mode, Progress, SplitOptions};
use anyhow::{Context, Result, bail, ensure};
use std::{env, path::PathBuf, process::Stdio};
use tempfile::TempDir;
use tokio::{
    io::{AsyncBufReadExt, BufReader},
    process::Command,
};

fn python() -> PathBuf {
    if let Some(path) = env::var_os("STILLTRACK_DEMUCS_PYTHON") {
        return path.into();
    }
    let venv = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("demucs/.venv");
    if cfg!(windows) {
        venv.join("Scripts/python.exe")
    } else {
        venv.join("bin/python")
    }
}

pub async fn split(
    mode: Mode,
    dir: &TempDir,
    options: &SplitOptions,
    progress: &Progress,
) -> Result<(String, String)> {
    let model = match (options.engine, mode) {
        (Engine::DeFormer, Mode::Two | Mode::Four | Mode::Six | Mode::Twelve) => "deformer_s",
        (Engine::Demucs, Mode::Two | Mode::Four) => "htdemucs",
        (Engine::Demucs, Mode::Hifi | Mode::HifiFour) => "htdemucs_ft",
        (Engine::Demucs, Mode::MdxTwo | Mode::MdxFour) => "mdx_extra_q",
        (Engine::Demucs, Mode::Six) => "htdemucs_6s",
        _ => bail!("Unsupported model and mode combination."),
    };
    std::fs::write(
        dir.path().join("separate.py"),
        include_bytes!("../demucs/separate.py"),
    )?;
    if options.engine == Engine::DeFormer {
        std::fs::write(
            dir.path().join("deformer_onnx.py"),
            include_bytes!("../demucs/deformer_onnx.py"),
        )?;
    }
    let mut child = Command::new(python())
        .args(["-I", "-B", "separate.py", model])
        .args(mode.names())
        .current_dir(dir.path())
        .stdout(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .context("Set up the model environment in demucs/.venv or choose Rust DSP.")?;
    let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
    let mut result = None;
    while let Some(line) = lines.next_line().await? {
        if let Some(update) = line.strip_prefix("progress ") {
            let (percent, stage) = update
                .split_once(' ')
                .context("Malformed progress update")?;
            progress.update(percent.parse()?, stage);
        } else if let Some(output) = line.strip_prefix("result ") {
            result = Some(output.to_owned());
        }
    }
    let status = child.wait().await?;
    if !status.success() {
        match status.code() {
            Some(2) => bail!(
                "Could not load {model}. Check your connection for the first model download or choose Rust DSP."
            ),
            Some(3) => bail!("Install the packages in demucs/requirements.txt or choose Rust DSP."),
            _ => bail!("{model} could not separate this track. See the server log for details."),
        }
    }
    let output = result.context("Missing model result")?;
    let (device, analysis) = output
        .split_once(' ')
        .context("Missing instrument analysis")?;
    ensure!(matches!(device, "cuda" | "cpu"), "Unexpected model device");
    Ok((analysis.to_owned(), device.to_owned()))
}

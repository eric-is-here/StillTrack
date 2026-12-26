use anyhow::{Result, ensure};
use axum::{Json, extract::Path, http::HeaderMap, response::IntoResponse};
use serde::Serialize;
use std::{collections::BTreeMap, sync::Mutex};

#[derive(Clone, Serialize)]
struct Status {
    percent: u8,
    stage: String,
}

// Only in-flight requests have entries. The split response remains a normal ZIP.
static JOBS: Mutex<BTreeMap<String, Status>> = Mutex::new(BTreeMap::new());

pub async fn current(Path(id): Path<String>) -> impl IntoResponse {
    let status = JOBS.lock().unwrap().get(&id).cloned();
    ([("cache-control", "no-store")], Json(status))
}

pub struct Progress(Option<String>);

impl Progress {
    pub fn start(headers: &HeaderMap) -> Result<Self> {
        let Some(id) = headers.get("x-stilltrack-job") else {
            return Ok(Self(None));
        };
        let id = id.to_str()?;
        ensure!(
            id.len() == 36 && id.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-'),
            "Invalid job ID"
        );
        let mut jobs = JOBS.lock().unwrap();
        ensure!(!jobs.contains_key(id), "Job already running");
        jobs.insert(
            id.to_owned(),
            Status {
                percent: 0,
                stage: "Reading file".into(),
            },
        );
        Ok(Self(Some(id.to_owned())))
    }

    pub fn update(&self, percent: u8, stage: &str) {
        let Some(id) = &self.0 else { return };
        if let Some(status) = JOBS.lock().unwrap().get_mut(id) {
            // A GPU retry may repeat work. Reserve 100% for the loaded player.
            status.percent = status.percent.max(percent.min(99));
            if status.stage != stage {
                stage.clone_into(&mut status.stage);
            }
        }
    }
}

impl Drop for Progress {
    fn drop(&mut self) {
        if let Some(id) = &self.0 {
            JOBS.lock().unwrap().remove(id);
        }
    }
}

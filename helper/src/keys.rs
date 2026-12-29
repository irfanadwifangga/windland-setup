pub mod parser;

use parser::{Section, parse};
use serde::Serialize;

#[derive(Serialize)]
struct Output {
    ok: bool,
    sections: Vec<Section>,
}

pub fn list() {
    match std::fs::read_to_string(crate::glazewm::config_path()) {
        Ok(text) => {
            let output = Output {
                ok: true,
                sections: parse(&text),
            };
            println!("{}", serde_json::to_string(&output).unwrap());
        }
        Err(_) => {
            println!(
                "{}",
                serde_json::json!({ "ok": false, "error": "no-config" })
            );
        }
    }
}

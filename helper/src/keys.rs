mod parser;

use parser::{Section, parse};
use serde::Serialize;

#[derive(Serialize)]
struct Output {
    ok: bool,
    sections: Vec<Section>,
}

pub fn list() {
    // same lookup order as the Bun version
    let path = std::env::var("WINDLAND_GLAZEWM_CONFIG")
        .or_else(|_| std::env::var("GLAZEWM_CONFIG_PATH"))
        .unwrap_or_else(|_| {
            let home = std::env::var("USERPROFILE").unwrap_or_default();
            format!(r"{home}\.glzr\glazewm\config.yaml")
        });

    match std::fs::read_to_string(path) {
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

mod idle;
mod keys;

use idle::seconds;
use keys::list;

fn main() {
    // skip(1): the first argument is the program path
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(|arg| arg.as_str()).collect();

    match args.as_slice() {
        ["keys", "list"] => list(),
        ["idle", "seconds"] => seconds(),
        _ => println!(
            "{}",
            serde_json::json!({ "ok": false, "error": "unknown action" })
        ),
    }
}

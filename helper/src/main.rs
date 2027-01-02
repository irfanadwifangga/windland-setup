mod apptime;
mod audio;
mod bar;
mod browser;
mod calendar;
mod dev;
mod ci;
mod claude;
mod clipboard;
mod convert;
mod devices;
mod doctor;
mod downloads;
mod drive;
mod files;
mod game;
mod glazewm;
mod handles;
mod icons;
mod idle;
mod keys;
mod lan;
mod layout;
mod lifetime;
mod log;
mod lyrics;
mod media;
mod notes;
mod notifications;
mod output;
mod outputs;
mod picked;
mod picker;
mod pictures;
mod ports;
mod power;
mod put;
mod launcher;
mod quiet;
mod rain;
mod recent;
mod repos;
mod results;
mod retile;
mod running;
mod sent;
mod settings;
mod share;
mod shelf;
mod shell;
mod sound;
mod store;
mod terminal;
mod timers;
mod volume;
mod web;
mod windows;
mod winget;
mod zoom;

fn main() {
    handles::keep_from_children();
    // skip(1): the first argument is the program path
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(|arg| arg.as_str()).collect();
    log::set_command(&args);

    match args.as_slice() {
        ["keys", "list"] => keys::list(),
        ["idle", "seconds"] => idle::seconds(),
        ["notifications", "list"] => notifications::list(),
        ["notifications", "watch"] => notifications::watch(),
        ["media", rest @ ..] => media::run(rest),
        ["sound", rest @ ..] => sound::run(rest),
        ["volume", rest @ ..] => volume::run(rest),
        ["calendar", rest @ ..] => calendar::run(rest),
        ["quiet", rest @ ..] => quiet::run(rest),
        ["launcher", rest @ ..] => launcher::run(rest),
        ["game", rest @ ..] => game::run(rest),
        ["apptime", rest @ ..] => apptime::run(rest),
        ["icons", rest @ ..] => icons::run(rest),
        ["clipboard", rest @ ..] => clipboard::run(rest),
        ["pick", rest @ ..] => picker::run(rest),
        ["timer", rest @ ..] => timers::run(rest),
        ["audio", rest @ ..] => audio::run(rest),
        ["notify", rest @ ..] => terminal::notify(rest),
        ["claude", rest @ ..] => claude::run(rest),
        ["bar", rest @ ..] => bar::run(rest),
        ["lyrics", rest @ ..] => lyrics::run(rest),
        ["power", rest @ ..] => power::run(rest),
        ["share", rest @ ..] => share::run(rest),
        ["shelf", rest @ ..] => shelf::run(rest),
        ["picked", rest @ ..] => picked::run(rest),
        ["drive", rest @ ..] => drive::run(rest),
        ["put", rest @ ..] => put::run(rest),
        ["convert", rest @ ..] => convert::run(rest),
        ["result", rest @ ..] => results::run(rest),
        ["rain", rest @ ..] => rain::run(rest),
        ["devices", rest @ ..] => devices::run(rest),
        ["browser", rest @ ..] => browser::run(rest),
        ["terminal", rest @ ..] => terminal::run(rest),
        ["doctor"] => doctor::run(),
        ["log"] => log::show(),
        ["settings"] => settings::show(),
        ["--version"] => println!("windland {}", env!("CARGO_PKG_VERSION")),
        ["zoom", rest @ ..] => exit_on_error("zoom", zoom::run(dry_run(rest))),
        ["windows", rest @ ..] => windows::run(rest),
        ["retile", rest @ ..] => exit_on_error("retile", retile::run(dry_run(rest))),
        ["layout", rest @ ..] => exit_on_error("layout", layout::run(rest)),
        _ => output::print_error("unknown action"),
    }
}

fn dry_run(rest: &[&str]) -> bool {
    rest.contains(&"--dry-run")
}

/// Shortcut commands print nothing on success; on failure: a message and exit code 1.
fn exit_on_error(name: &str, result: Result<(), glazewm::Error>) {
    if let Err(error) = result {
        eprintln!("{name}: {error}");
        log::error(&error.to_string());
        std::process::exit(1);
    }
}

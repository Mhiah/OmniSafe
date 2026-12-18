use clap::Parser;
use omnisafe_cli::{run, Cli};
use omnisafe_sdk::{looks_secret, network, Client};
use serde_json::json;
use std::process::ExitCode;

fn main() -> ExitCode {
    // Before anything reads or repeats the arguments.
    if std::env::args().any(|a| a.split('=').any(looks_secret)) {
        eprintln!("omnisafe: that looks like a secret key (S...). No command here needs one, and nothing was done with it. It may still be in your shell's history.");
        return ExitCode::from(2);
    }
    let cli = Cli::parse();
    match run(&cli, &Client::testnet()) {
        Ok(a) => {
            if cli.json {
                println!("{:#}", a.json);
            } else {
                print!("Stellar {}, read only\n\n{}", network::NAME, a.text);
            }
            ExitCode::from(if a.good { 0 } else { 1 })
        }
        Err(e) => {
            if cli.json {
                println!("{:#}", json!({ "error": e.to_string() }));
            }
            eprintln!("omnisafe: {e}");
            ExitCode::from(2)
        }
    }
}

//! Helpers shared by the contract tests. Never part of a contract build.

extern crate std;

use soroban_sdk::{
    testutils::{EnvTestConfig, Events as _},
    xdr::{ContractEventBody, ScVal},
    Env,
};
use std::{format, string::String, vec::Vec};

/// An Env that approves every `require_auth` and writes no snapshot files.
pub fn test_env() -> Env {
    let env = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    env.mock_all_auths();
    env
}

/// Topic strings of the last call's events, as an indexer would see them.
pub fn event_topics(env: &Env) -> Vec<Vec<String>> {
    env.events()
        .all()
        .events()
        .iter()
        .map(|e| {
            let ContractEventBody::V0(body) = &e.body;
            body.topics
                .iter()
                .map(|t| match t {
                    ScVal::Symbol(s) => s.to_utf8_string_lossy(),
                    other => format!("{other:?}"),
                })
                .collect()
        })
        .collect()
}

//! `z:<tenant>:veil`: the Veil dating contract. All rules live in `logic`;
//! this file only connects them to the T3N host (caller identity, clock and
//! the tenant's private key-value maps).

pub mod logic;

#[cfg(target_arch = "wasm32")]
mod guest {
    use super::logic::{self, Ctx, Store, VeilError};

    wit_bindgen::generate!({
        world: "veil",
        path: "wit",
        generate_all,
    });

    use exports::z::veil::contracts::{GenericInput, Guest};
    use host::interfaces::{kv_store, logging};
    use host::tenant::tenant_context;

    /// The tenant's private maps, named `z:<tenant hex>:<tail>`.
    struct Kv {
        prefix: String,
    }

    impl Kv {
        fn new() -> Self {
            Self { prefix: format!("z:{}:", hex::encode(tenant_context::tenant_did())) }
        }
    }

    impl Store for Kv {
        fn get(&self, map: &str, key: &[u8]) -> Result<Option<Vec<u8>>, String> {
            kv_store::get(&format!("{}{map}", self.prefix), key)
        }
        fn put(&mut self, map: &str, key: &[u8], value: &[u8]) -> Result<(), String> {
            kv_store::put(&format!("{}{map}", self.prefix), key, value)
        }
        fn delete(&mut self, map: &str, key: &[u8]) -> Result<bool, String> {
            kv_store::delete(&format!("{}{map}", self.prefix), key)
        }
    }

    fn ctx() -> Ctx {
        Ctx {
            caller: tenant_context::calling_user_did(),
            delegated: tenant_context::is_delegated(),
            now_secs: tenant_context::cluster_timestamp_secs(),
        }
    }

    fn input(req: &GenericInput) -> &[u8] {
        req.input.as_deref().unwrap_or(b"{}")
    }

    /// Serialise a reply. Logs only the operation name, never a value.
    fn finish(op: &str, result: Result<serde_json::Value, VeilError>) -> Result<Vec<u8>, String> {
        match result {
            Ok(value) => {
                let _ = logging::info(&format!("{op}: ok"));
                serde_json::to_vec(&value).map_err(|e| e.to_string())
            }
            Err(e) => {
                let _ = logging::info(&format!("{op}: refused"));
                Err(e.to_string())
            }
        }
    }

    struct Component;

    impl Guest for Component {
        fn save_profile(req: GenericInput) -> Result<Vec<u8>, String> {
            finish("save_profile", logic::save_profile(&mut Kv::new(), &ctx(), input(&req)))
        }
        fn my_profile(_req: GenericInput) -> Result<Vec<u8>, String> {
            finish("my_profile", logic::my_profile(&Kv::new(), &ctx()))
        }
        fn likes_you(_req: GenericInput) -> Result<Vec<u8>, String> {
            finish("likes_you", logic::likes_you(&Kv::new(), &ctx()))
        }
        fn rewind(_req: GenericInput) -> Result<Vec<u8>, String> {
            finish("rewind", logic::rewind(&mut Kv::new(), &ctx()))
        }
        fn my_settings(_req: GenericInput) -> Result<Vec<u8>, String> {
            finish("my_settings", logic::my_settings(&Kv::new(), &ctx()))
        }
        fn save_settings(req: GenericInput) -> Result<Vec<u8>, String> {
            finish("save_settings", logic::save_settings(&mut Kv::new(), &ctx(), input(&req)))
        }
        fn feed(_req: GenericInput) -> Result<Vec<u8>, String> {
            finish("feed", logic::feed(&Kv::new(), &ctx()))
        }
        fn like(req: GenericInput) -> Result<Vec<u8>, String> {
            finish("like", logic::like(&mut Kv::new(), &ctx(), input(&req)))
        }
        fn pass(req: GenericInput) -> Result<Vec<u8>, String> {
            finish("pass", logic::pass(&mut Kv::new(), &ctx(), input(&req)))
        }
        fn matches(_req: GenericInput) -> Result<Vec<u8>, String> {
            finish("matches", logic::matches(&Kv::new(), &ctx()))
        }
        fn send_message(req: GenericInput) -> Result<Vec<u8>, String> {
            finish("send_message", logic::send_message(&mut Kv::new(), &ctx(), input(&req)))
        }
        fn messages(req: GenericInput) -> Result<Vec<u8>, String> {
            finish("messages", logic::messages(&Kv::new(), &ctx(), input(&req)))
        }
        fn unmatch(req: GenericInput) -> Result<Vec<u8>, String> {
            finish("unmatch", logic::unmatch(&mut Kv::new(), &ctx(), input(&req)))
        }
        fn report(req: GenericInput) -> Result<Vec<u8>, String> {
            finish("report", logic::report(&mut Kv::new(), &ctx(), input(&req)))
        }
        fn stats(_req: GenericInput) -> Result<Vec<u8>, String> {
            finish("stats", logic::stats(&Kv::new()))
        }
        fn verify_face(req: GenericInput) -> Result<Vec<u8>, String> {
            finish("verify_face", logic::verify_face(&mut Kv::new(), &ctx(), input(&req)))
        }
        fn seed_demo(req: GenericInput) -> Result<Vec<u8>, String> {
            finish("seed_demo", logic::seed_demo(&mut Kv::new(), &ctx(), &tenant_context::tenant_did(), input(&req)))
        }
        fn delete_account(_req: GenericInput) -> Result<Vec<u8>, String> {
            finish("delete_account", logic::delete_account(&mut Kv::new(), &ctx()))
        }
    }

    export!(Component);
}

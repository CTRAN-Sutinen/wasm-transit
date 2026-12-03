//! The IdP authenticates the identity. The host verifies the JWT and
//! reads the roles claim. This module owns only the decision, over
//! the policy document (kind `policy`) that the host pushes on each
//! call, and the module never caches across calls. `validate` is the
//! policy's check in the kind table (D-202). transit-authz holds the
//! property tests.

#![forbid(unsafe_code)]

use serde::{Deserialize, Serialize};
#[cfg(feature = "bindings")]
use ts_rs::TS;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", derive(schemars::JsonSchema))]
#[cfg_attr(feature = "bindings", ts(export, export_to = "cap_authz/"))]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum Request {
    Authorize {
        identity: transit_authz::Identity,
        action: String,
        pointer: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "bindings", ts(optional))]
        class: Option<String>,
        #[cfg_attr(feature = "bindings", ts(as = "transit_authz::Policy"))]
        policy: cap_abi::Current<transit_authz::Policy>,
    },
    Effective {
        identity: transit_authz::Identity,
        #[cfg_attr(feature = "bindings", ts(as = "transit_authz::Policy"))]
        policy: cap_abi::Current<transit_authz::Policy>,
    },
    Validate {
        #[cfg_attr(feature = "bindings", ts(as = "transit_authz::Policy"))]
        policy: cap_abi::Base<transit_authz::Policy>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "bindings", ts(optional))]
        targets: Option<Vec<transit_authz::Target>>,
    },
    ByRole {
        #[cfg_attr(feature = "bindings", ts(as = "transit_authz::Policy"))]
        policy: cap_abi::Current<transit_authz::Policy>,
    },
    PutRule {
        #[cfg_attr(feature = "bindings", ts(as = "transit_authz::Policy"))]
        policy: cap_abi::Current<transit_authz::Policy>,
        rule: transit_authz::Rule,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "bindings", ts(optional))]
        was: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "bindings", ts(optional))]
        targets: Option<Vec<transit_authz::Target>>,
    },
    RemoveRule {
        #[cfg_attr(feature = "bindings", ts(as = "transit_authz::Policy"))]
        policy: cap_abi::Current<transit_authz::Policy>,
        name: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "bindings", ts(optional))]
        targets: Option<Vec<transit_authz::Target>>,
    },
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", derive(schemars::JsonSchema))]
#[cfg_attr(feature = "bindings", ts(export, export_to = "cap_authz/"))]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum Response {
    Authorize {
        decision: transit_authz::Decision,
    },
    Effective {
        effective: transit_authz::EffectivePolicy,
    },
    Validate {
        issues: Vec<transit_authz::PolicyIssue>,
        warnings: Vec<transit_authz::PolicyWarning>,
        document: Option<String>,
        document_hash: Option<String>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        #[cfg_attr(feature = "bindings", ts(optional, as = "Option<Vec<String>>"))]
        unknown_fields: Vec<String>,
    },
    ByRole {
        roles: Vec<transit_authz::RoleView>,
    },
    PutRule {
        policy: transit_authz::Policy,
        issues: Vec<transit_authz::PolicyIssue>,
        warnings: Vec<transit_authz::PolicyWarning>,
    },
    RemoveRule {
        policy: transit_authz::Policy,
        issues: Vec<transit_authz::PolicyIssue>,
        warnings: Vec<transit_authz::PolicyWarning>,
    },
}

pub fn dispatch(request: Request) -> Result<Response, String> {
    match request {
        Request::Authorize {
            identity,
            action,
            pointer,
            class,
            policy,
        } => {
            let Some(action) = transit_authz::Action::parse(&action) else {
                return Err(format!(
                    "unknown action {action:?}: want \"read\", \"write\", \"audit\" or \"admin\""
                ));
            };
            Ok(Response::Authorize {
                decision: transit_authz::authorize_class(
                    &policy,
                    &identity,
                    action,
                    &pointer,
                    class.as_deref(),
                ),
            })
        }
        Request::Effective { identity, policy } => Ok(Response::Effective {
            effective: transit_authz::effective(&policy, &identity),
        }),
        Request::ByRole { policy } => Ok(Response::ByRole {
            roles: transit_authz::by_role(&policy),
        }),
        Request::PutRule {
            policy,
            rule,
            was,
            targets,
        } => {
            let policy = transit_authz::put_rule(&policy, rule, was.as_deref());
            let checked = transit_authz::validate(&policy, targets.as_deref());
            Ok(Response::PutRule {
                policy,
                issues: checked.issues,
                warnings: checked.warnings,
            })
        }
        Request::RemoveRule {
            policy,
            name,
            targets,
        } => {
            let policy = transit_authz::remove_rule(&policy, &name);
            let checked = transit_authz::validate(&policy, targets.as_deref());
            Ok(Response::RemoveRule {
                policy,
                issues: checked.issues,
                warnings: checked.warnings,
            })
        }
        Request::Validate { policy, targets } => {
            let checked = transit_authz::validate(&policy.0, targets.as_deref());
            let (document, document_hash) = if checked.issues.is_empty() {
                let document = cap_abi::canonical_bytes(&policy.0)?;
                let hash = cap_abi::content_hash(document.as_bytes());
                (Some(document), Some(hash))
            } else {
                (None, None)
            };
            Ok(Response::Validate {
                issues: checked.issues,
                warnings: checked.warnings,
                document,
                document_hash,
                unknown_fields: cap_abi::request_unknown_fields(),
            })
        }
    }
}

pub fn dispatch_json(text: &str) -> String {
    cap_abi::answer(text, dispatch)
}

pub fn dispatch_bytes(op: u32, _bytes: &[u8]) -> String {
    serde_json::json!({ "error": { "message": format!("unknown bulk op {op}: the policy document is JSON (authorize)") } })
        .to_string()
}

#[cfg(feature = "examples")]
pub mod examples;

cap_abi::capability! {
    id: "authz",
    json: dispatch_json,
    bytes: dispatch_bytes,
    documents: [],
    request: Request,
    response: Response,
    speaks: &[("policy", &[1])],
}

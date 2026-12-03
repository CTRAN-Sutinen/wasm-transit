//! Change classes and `admin` (docs/units/storage-model.md, "Permissions per
//! change"). A rule's target is a write rule's name or one class of it. A
//! class target grants a write of that class and nothing else, a bare name
//! grants every class, and the route's check (no class) never refuses a write
//! that some class allows.

use proptest::collection::vec;
use proptest::prelude::*;
use transit_authz::{
    authorize, authorize_class, by_role, effective, put_rule, remove_rule, validate, Action,
    ChangeClass, Identity, Policy, PolicyIssue, PolicyWarning, Rule, Target,
};

fn rule(name: &str, roles: &[&str], pointers: &[&str], actions: &[&str]) -> Rule {
    Rule {
        name: name.into(),
        roles: roles.iter().map(|s| s.to_string()).collect(),
        pointers: pointers.iter().map(|s| s.to_string()).collect(),
        actions: actions.iter().map(|s| s.to_string()).collect(),
        extra: Default::default(),
    }
}

fn id(roles: &[&str]) -> Identity {
    Identity {
        sub: "u".into(),
        roles: roles.iter().map(|s| s.to_string()).collect(),
    }
}

fn may(p: &Policy, roles: &[&str], action: Action, pointer: &str, class: Option<&str>) -> bool {
    authorize_class(p, &id(roles), action, pointer, class).allow
}

#[test]
fn a_class_target_grants_only_a_write_of_that_class() {
    let p = Policy::current(vec![rule("surveys", &["surveyor"], &["stops/survey"], &["write"])]);
    assert!(may(&p, &["surveyor"], Action::Write, "stops", Some("survey")));
    assert!(!may(&p, &["surveyor"], Action::Write, "stops", Some("planned")));
    assert!(!may(&p, &["surveyor"], Action::Write, "stop_requests", Some("survey")));
    for action in [Action::Read, Action::Audit, Action::Admin] {
        assert!(!may(&p, &["surveyor"], action, "stops", None), "{action:?}");
        assert!(!may(&p, &["surveyor"], action, "stops", Some("survey")), "{action:?}");
    }
}

#[test]
fn a_bare_pointer_grants_every_class() {
    let p = Policy::current(vec![rule("stops", &["planner"], &["stops"], &["write"])]);
    for class in ["survey", "planned", "in_service", "anything"] {
        assert!(may(&p, &["planner"], Action::Write, "stops", Some(class)));
    }
    let star = Policy::current(vec![rule("all", &["admin"], &["*"], &["*"])]);
    assert!(may(&star, &["admin"], Action::Write, "stops", Some("survey")));
}

#[test]
fn admin_is_its_own_action() {
    let p = Policy::current(vec![
        rule("readers", &["staff"], &["*"], &["read", "write", "audit"]),
        rule("keepers", &["keeper"], &["policy"], &["admin"]),
        rule("root", &["root"], &["*"], &["*"]),
    ]);
    assert!(!may(&p, &["staff"], Action::Admin, "policy", None));
    assert!(may(&p, &["keeper"], Action::Admin, "policy", None));
    assert!(!may(&p, &["keeper"], Action::Write, "policy", None), "admin does not imply write");
    assert!(!may(&p, &["keeper"], Action::Admin, "stops", None));
    assert!(may(&p, &["root"], Action::Admin, "policy", None));
    assert_eq!(Action::parse("admin"), Some(Action::Admin));
}

#[test]
fn a_class_target_takes_write_alone() {
    let check = |actions: &[&str]| {
        validate(
            &Policy::current(vec![
                rule("root", &["root"], &["*"], &["*"]),
                rule("s", &["s"], &["stops/survey"], actions),
            ]),
            None,
        )
        .issues
    };
    assert!(check(&["write"]).is_empty());
    let refused = PolicyIssue::ClassTakesWriteOnly {
        rule: "s".into(),
        target: "stops/survey".into(),
    };
    for actions in [&["read"][..], &["write", "read"], &["*"], &[]] {
        assert_eq!(check(actions), vec![refused.clone()], "{actions:?}");
    }
}

#[test]
fn a_malformed_target_is_refused() {
    for target in ["stops/", "/survey", "a/b/c", " ", "stops/ "] {
        let issues = validate(
            &Policy::current(vec![rule("s", &["s"], &[target], &["write"])]),
            None,
        )
        .issues;
        assert_eq!(
            issues,
            vec![PolicyIssue::BadTarget {
                rule: "s".into(),
                target: target.into()
            }],
            "{target:?}"
        );
    }
}

fn targets() -> Vec<Target> {
    let class = |n: &str| ChangeClass {
        name: n.into(),
        about: n.into(),
    };
    vec![
        Target {
            pointer: "stops".into(),
            classes: vec![class("survey"), class("planned")],
        },
        Target {
            pointer: "policy".into(),
            classes: vec![],
        },
        Target {
            pointer: "build.*".into(),
            classes: vec![],
        },
    ]
}

#[test]
fn a_target_the_deployment_lacks_is_named_and_kept() {
    let p = Policy::current(vec![
        rule("root", &["root"], &["*", "policy"], &["*"]),
        rule("ok", &["s"], &["stops", "stops/survey", "build.ride-now"], &["write"]),
        rule("typo", &["s"], &["stop", "stops/surevy", "build."], &["write"]),
    ]);
    let v = validate(&p, Some(&targets()));
    assert!(v.issues.is_empty(), "{:?}", v.issues);
    let unknown: Vec<_> = ["stop", "stops/surevy", "build."]
        .iter()
        .map(|t| PolicyWarning::UnknownTarget {
            rule: "typo".into(),
            target: t.to_string(),
        })
        .collect();
    assert_eq!(v.warnings, unknown);
    assert!(validate(&p, None).warnings.is_empty(), "no targets, nothing judged");
}

#[test]
fn a_policy_nobody_can_open_is_named() {
    let writes = Policy::current(vec![rule("w", &["a"], &["policy"], &["write"])]);
    assert_eq!(validate(&writes, None).warnings, vec![PolicyWarning::NoPolicyAdmin]);
    let both = Policy::current(vec![rule("w", &["a"], &["policy"], &["write", "admin"])]);
    assert!(validate(&both, None).warnings.is_empty());
}

#[test]
fn by_role_lists_every_named_role_once() {
    let p = Policy::current(vec![
        rule("b", &["planner", "admin"], &["plans"], &["write"]),
        rule("a", &["admin"], &["policy"], &["write", "admin"]),
        rule("never", &[], &["*"], &["*"]),
    ]);
    let views = by_role(&p);
    let roles: Vec<_> = views.iter().map(|v| v.role.as_str()).collect();
    assert_eq!(roles, vec!["admin", "planner"]);
    assert_eq!(views[0].rules, vec!["a".to_string(), "b".to_string()]);
    assert_eq!(views[1].rules, vec!["b".to_string()]);
}

#[test]
fn put_replaces_in_place_and_remove_takes_out() {
    let p = Policy::current(vec![
        rule("a", &["x"], &["stops"], &["write"]),
        rule("b", &["y"], &["plans"], &["write"]),
    ]);
    let renamed = put_rule(&p, rule(" a2 ", &["z", "x", "x", ""], &["stops"], &["write"]), Some("a"));
    assert_eq!(renamed.rules[0], rule("a2", &["x", "z"], &["stops"], &["write"]));
    assert_eq!(renamed.rules[1], p.rules[1]);
    let added = put_rule(&p, rule("c", &["x"], &["edits"], &["write"]), None);
    assert_eq!(added.rules.len(), 3);
    assert_eq!(remove_rule(&added, "c"), p);
    assert_eq!(remove_rule(&p, "missing"), p);
}

fn role() -> impl Strategy<Value = String> {
    proptest::sample::select(vec!["admin".to_string(), "planner".into(), "surveyor".into()])
}

fn target() -> impl Strategy<Value = String> {
    proptest::sample::select(vec![
        "*".to_string(),
        "stops".into(),
        "stops/survey".into(),
        "stops/planned".into(),
        "policy".into(),
        "edits/detour".into(),
    ])
}

fn action_name() -> impl Strategy<Value = String> {
    proptest::sample::select(vec![
        "*".to_string(),
        "read".into(),
        "write".into(),
        "audit".into(),
        "admin".into(),
    ])
}

fn any_rule() -> impl Strategy<Value = Rule> {
    (
        "[a-z]{1,4}",
        vec(role(), 0..3),
        vec(target(), 0..3),
        vec(action_name(), 0..3),
    )
        .prop_map(|(name, roles, pointers, actions)| Rule {
            name,
            roles,
            pointers,
            actions,
            extra: Default::default(),
        })
}

fn any_action() -> impl Strategy<Value = Action> {
    proptest::sample::select(Action::ALL.to_vec())
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(256))]

    /// The route's check never refuses what some class allows.
    #[test]
    fn a_class_allow_implies_the_route_allow(
        rules in vec(any_rule(), 0..5),
        roles in vec(role(), 0..3),
        class in proptest::sample::select(vec!["survey", "planned", "detour"]),
        pointer in proptest::sample::select(vec!["stops", "edits", "policy"]),
    ) {
        let p = Policy::current(rules);
        let i = Identity { sub: "u".into(), roles };
        if authorize_class(&p, &i, Action::Write, pointer, Some(class)).allow {
            prop_assert!(authorize(&p, &i, Action::Write, pointer).allow);
        }
    }

    /// A class question is never answered by a class target of another class.
    #[test]
    fn a_class_never_borrows_another_class(
        rules in vec(any_rule(), 0..5),
        roles in vec(role(), 0..3),
    ) {
        let p = Policy::current(rules);
        let i = Identity { sub: "u".into(), roles };
        let d = authorize_class(&p, &i, Action::Write, "stops", Some("in_service"));
        if d.allow {
            let rule = p.rules.iter().find(|r| Some(&r.name) == d.matched_rule.as_ref()).unwrap();
            prop_assert!(rule.pointers.is_empty() || rule.pointers.iter().any(|t| t == "*" || t == "stops"));
        }
    }

    /// The verdict does not depend on rule order, with or without a class.
    #[test]
    fn the_class_verdict_is_order_insensitive(
        rules in vec(any_rule(), 0..5),
        roles in vec(role(), 0..3),
        action in any_action(),
        class in proptest::option::of(proptest::sample::select(vec!["survey", "planned"])),
    ) {
        let mut reversed = rules.clone();
        reversed.reverse();
        let i = Identity { sub: "u".into(), roles };
        prop_assert_eq!(
            authorize_class(&Policy::current(rules), &i, action, "stops", class).allow,
            authorize_class(&Policy::current(reversed), &i, action, "stops", class).allow,
        );
    }

    /// A role's view is the projection of an identity holding that role alone.
    #[test]
    fn by_role_is_effective_for_each_role(rules in vec(any_rule(), 0..5)) {
        let p = Policy::current(rules);
        for view in by_role(&p) {
            let alone = Identity { sub: "x".into(), roles: vec![view.role.clone()] };
            prop_assert_eq!(&view.capabilities, &effective(&p, &alone).capabilities);
        }
    }

    /// Putting a rule changes that rule alone; putting it twice is putting it once.
    #[test]
    fn put_changes_one_rule(rules in vec(any_rule(), 1..5), new in any_rule()) {
        let p = Policy::current(rules);
        let was = p.rules[0].name.clone();
        let once = put_rule(&p, new.clone(), Some(&was));
        let twice = put_rule(&once, new.clone(), None);
        prop_assert_eq!(&once, &twice);
        prop_assert_eq!(once.rules.len(), p.rules.len());
        prop_assert_eq!(&once.rules[1..], &p.rules[1..]);
    }
}

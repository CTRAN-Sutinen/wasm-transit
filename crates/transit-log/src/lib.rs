//! The append-only log of the agency's record (D-190). The op
//! contracts are in `crates/cap-log/OPS.md`.
//!
//! This crate never reads a record. A record is JSON named by kind and id.
//! The owning capability splits its document into records and joins them
//! back ([`split`], [`join`]), so one log can hold two capabilities' kinds
//! and one entry can change both. A `before` hashes the record as stored,
//! never a migrated copy. The caller supplies the hash function
//! (`cap_abi::record_hash`), so the crate is pure.

pub mod receive;
pub mod references;
pub use receive::{
    receive, Conflict, Failed, MadeDocument, Moved, OpCall, Received, Refused, Write,
};
pub use references::{
    added, added_in, blame, broken, named, naming, touched, touched_in, unjudged, values_at,
    Broken, Declared, EntryRef, KindReferences, KindVersion, Naming, RecordKind, Unjudged,
};
use std::collections::BTreeMap;

#[cfg(feature = "bindings")]
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const ENTRY_VERSION: u32 = 1;

pub const CHECKPOINT_VERSION: u32 = 1;

transit_version::kind_tag!(EntryKind = "log_entry");

transit_version::kind_tag!(CheckpointKind = "log_checkpoint");

pub type Hash<'a> = &'a dyn Fn(&Value) -> String;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(JsonSchema))]
pub struct Intent {
    pub op: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub args_hash: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    /// A claim beside the host's `at_ms`, never the entry's time.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub claimed_at_ms: Option<u64>,
    #[serde(flatten)]
    pub extra: transit_version::Extra,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(JsonSchema))]
pub struct Header {
    pub log: String,
    /// From 1.
    pub seq: u64,
    pub writer: String,
    pub at_ms: u64,
    pub module: String,
    pub intent: Intent,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(JsonSchema))]
pub struct Change {
    pub kind: String,
    pub version: u32,
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub before: Option<String>,
    /// Absent when the entry takes the record out of the fold.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub after: Option<Value>,
    #[serde(flatten)]
    pub extra: transit_version::Extra,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(JsonSchema))]
pub struct Entry {
    pub kind: EntryKind,
    pub schema_version: u32,
    pub log: String,
    pub seq: u64,
    pub writer: String,
    pub at_ms: u64,
    pub module: String,
    pub intent: Intent,
    /// In kind and id order. Empty only in an entry that closes a gap, a
    /// seal, or the start of a log that continues no record.
    pub changes: Vec<Change>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reverts: Option<u64>,
    /// The entry of a sealed log that this one reverts, in the log that
    /// continues it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reverts_sealed: Option<EntryPin>,
    /// Present only in a log's last entry.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seal: Option<Seal>,
    /// Present only in the first entry of a log that continues sealed logs.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start: Option<Start>,
    #[serde(flatten)]
    pub extra: transit_version::Extra,
}

/// The last entry of a log whose boundary moved
/// (`docs/FORMATS.md`, "Moving a log's boundary"). It changes no record.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(JsonSchema))]
pub struct Seal {
    /// Each kind the fold holds at the seal, and the log that continues it.
    pub continues: BTreeMap<String, String>,
    /// Every log the move seals, in order, this one among them. A process
    /// that finishes the move seals each one before it writes a start, so a
    /// crash between two seals of a merge strands no record.
    pub sources: Vec<String>,
    /// The hash of the fold at the entry before the seal, so the start entry
    /// names exactly what it copied.
    pub checkpoint: String,
    /// The kind table that the start entries follow.
    pub kind_table: String,
    #[serde(flatten)]
    pub extra: transit_version::Extra,
}

/// What the first entry of a log that continues sealed logs names. Its
/// changes create every record of the kinds it continues, as the sealed
/// folds hold them.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(JsonSchema))]
pub struct Start {
    /// In log order.
    pub from: Vec<Source>,
    /// Every idempotency key the sealed logs held, and the entry that
    /// landed it, so a resend lands nothing in this log. A split copies
    /// every key to each log, since a device resends only to the log that
    /// continues the kind it wrote.
    pub keys: BTreeMap<String, EntryRef>,
    #[serde(flatten)]
    pub extra: transit_version::Extra,
}

/// An entry by its place and its content, so an entry overwritten in the
/// store is detected.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(JsonSchema))]
pub struct EntryPin {
    pub log: String,
    pub seq: u64,
    /// The canonical hash of the entry as stored.
    pub hash: String,
}

impl EntryPin {
    pub fn of(log: &str, stored: &Stored, hash: Hash) -> Result<Self, String> {
        let value: Value =
            serde_json::from_str(&stored.text).map_err(|e| format!("entry {}: {e}", stored.seq))?;
        Ok(EntryPin {
            log: log.into(),
            seq: stored.seq,
            hash: hash(&value),
        })
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(JsonSchema))]
pub struct Source {
    pub log: String,
    /// The seal's seq.
    pub seq: u64,
    /// The seal's `checkpoint`.
    pub checkpoint: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(JsonSchema))]
pub struct Sealed {
    pub seq: u64,
    pub seal: Seal,
}

impl Sealed {
    pub fn refusal(&self, log: &str) -> String {
        let mut to: Vec<&str> = self.seal.continues.values().map(String::as_str).collect();
        to.sort();
        to.dedup();
        format!(
            "the {log} log was sealed at entry {}, and {} continues it",
            self.seq,
            to.join(" and ")
        )
    }
}

impl transit_version::Versioned for Entry {
    const KIND: &'static str = EntryKind::KIND;
    const READS: u32 = ENTRY_VERSION;
    fn schema_version(&self) -> u32 {
        self.schema_version
    }
}

impl Entry {
    pub fn new(header: Header, changes: Vec<Change>, reverts: Option<u64>) -> Self {
        Entry {
            kind: EntryKind,
            schema_version: ENTRY_VERSION,
            log: header.log,
            seq: header.seq,
            writer: header.writer,
            at_ms: header.at_ms,
            module: header.module,
            intent: header.intent,
            changes,
            reverts,
            reverts_sealed: None,
            seal: None,
            start: None,
            extra: Default::default(),
        }
    }
}

/// A record as the entry that wrote it stored it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(JsonSchema))]
pub struct Held {
    pub version: u32,
    pub value: Value,
}

pub type Records = BTreeMap<String, BTreeMap<String, Held>>;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(JsonSchema))]
pub struct Checkpoint {
    pub kind: CheckpointKind,
    pub schema_version: u32,
    pub log: String,
    pub seq: u64,
    pub records: Records,
    pub keys: BTreeMap<String, u64>,
    /// The fold stops at the seal: an entry after it is quarantined.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sealed: Option<Sealed>,
    #[serde(flatten)]
    pub extra: transit_version::Extra,
}

impl transit_version::Versioned for Checkpoint {
    const KIND: &'static str = CheckpointKind::KIND;
    const READS: u32 = CHECKPOINT_VERSION;
    fn schema_version(&self) -> u32 {
        self.schema_version
    }
}

impl Checkpoint {
    pub fn empty(log: &str) -> Self {
        Checkpoint {
            kind: CheckpointKind,
            schema_version: CHECKPOINT_VERSION,
            log: log.into(),
            seq: 0,
            records: Records::new(),
            keys: BTreeMap::new(),
            sealed: None,
            extra: Default::default(),
        }
    }

    pub fn get(&self, kind: &str, id: &str) -> Option<&Held> {
        self.records.get(kind)?.get(id)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(JsonSchema))]
pub struct KindRecords {
    pub kind: String,
    pub version: u32,
    pub records: BTreeMap<String, Value>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Composed {
    Entry(Entry),
    Unchanged,
    Landed(u64),
}

pub fn changes(fold: &Checkpoint, next: &[KindRecords], hash: Hash) -> Vec<Change> {
    let empty = BTreeMap::new();
    let mut out = Vec::new();
    let mut kinds: Vec<&KindRecords> = next.iter().collect();
    kinds.sort_by(|a, b| a.kind.cmp(&b.kind));
    for k in kinds {
        let held = fold.records.get(&k.kind).unwrap_or(&empty);
        let mut ids: Vec<&String> = held.keys().chain(k.records.keys()).collect();
        ids.sort();
        ids.dedup();
        for id in ids {
            let (was, now) = (held.get(id), k.records.get(id));
            let same = match (was, now) {
                (Some(w), Some(n)) => w.version == k.version && hash(&w.value) == hash(n),
                (None, None) => true,
                _ => false,
            };
            if same {
                continue;
            }
            out.push(Change {
                kind: k.kind.clone(),
                version: if now.is_some() {
                    k.version
                } else {
                    was.map_or(k.version, |w| w.version)
                },
                id: id.clone(),
                before: was.map(|w| hash(&w.value)),
                after: now.cloned(),
                extra: Default::default(),
            });
        }
    }
    out
}

pub fn compose(fold: &Checkpoint, header: Header, next: &[KindRecords], hash: Hash) -> Composed {
    if let Some(seq) = header.intent.key.as_ref().and_then(|k| fold.keys.get(k)) {
        return Composed::Landed(*seq);
    }
    let changes = changes(fold, next, hash);
    if changes.is_empty() {
        return Composed::Unchanged;
    }
    Composed::Entry(Entry::new(header, changes, None))
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(JsonSchema))]
pub struct Overlap {
    pub kind: String,
    pub id: String,
    pub seq: u64,
}

/// A write is checked against the records it changes, never the whole log's
/// head, so a change to another record does not refuse it. A change to the
/// same record is for a person to settle.
pub fn overlap(changes: &[Change], unread: &[Entry]) -> Option<Overlap> {
    changes.iter().find_map(|c| {
        unread
            .iter()
            .filter(|e| e.changes.iter().any(|u| u.kind == c.kind && u.id == c.id))
            .map(|e| e.seq)
            .max()
            .map(|seq| Overlap {
                kind: c.kind.clone(),
                id: c.id.clone(),
                seq,
            })
    })
}

/// The seal over `fold`, at the seq after it, of a move that seals only
/// this log. `continues` names the log that continues each kind of the log.
pub fn seal(
    fold: &Checkpoint,
    header: Header,
    continues: BTreeMap<String, String>,
    kind_table: &str,
    hash: Hash,
) -> Result<Entry, String> {
    let sources = vec![fold.log.clone()];
    seal_move(fold, header, continues, &sources, kind_table, hash)
}

/// The seal over `fold` of a move that seals every log in `sources`.
pub fn seal_move(
    fold: &Checkpoint,
    header: Header,
    continues: BTreeMap<String, String>,
    sources: &[String],
    kind_table: &str,
    hash: Hash,
) -> Result<Entry, String> {
    let mut sources = sources.to_vec();
    sources.sort();
    sources.dedup();
    let mut entry = Entry::new(header, Vec::new(), None);
    entry.seal = Some(Seal {
        continues,
        sources,
        checkpoint: fold_hash(fold, hash)?,
        kind_table: kind_table.into(),
        extra: Default::default(),
    });
    let mut check = fold.clone();
    apply(&mut check, &entry, hash)?;
    Ok(entry)
}

/// The first entry of `log`, which continues the sealed logs. Each
/// source is a sealed log's fold and its seal. The entry is a function of
/// the sources alone, so two processes that finish one move write the
/// same bytes: its writer, clock, and module are the seals'.
pub fn start(log: &str, sources: &[(Checkpoint, Entry)], hash: Hash) -> Result<Entry, String> {
    let mut sources: Vec<&(Checkpoint, Entry)> = sources.iter().collect();
    sources.sort_by(|a, b| a.0.log.cmp(&b.0.log));
    let Some((_, first)) = sources.first().copied() else {
        return Err("a start continues at least one sealed log".into());
    };
    let mut from = Vec::new();
    let mut changes: Vec<Change> = Vec::new();
    let mut keys = BTreeMap::new();
    let mut kinds: BTreeMap<&str, &str> = BTreeMap::new();
    let mut at_ms = 0;
    for (fold, sealing) in &sources {
        let (Some(sealed), Some(seal)) = (&fold.sealed, &sealing.seal) else {
            return Err(format!("the {} log is not sealed", fold.log));
        };
        if sealed.seq != sealing.seq || &sealed.seal != seal || sealing.log != fold.log {
            return Err(format!("the {} log's seal is not the one its fold holds", fold.log));
        }
        if seal.kind_table != first.seal.as_ref().map_or("", |s| s.kind_table.as_str()) {
            return Err("the seals follow two kind tables".into());
        }
        if Some(&seal.sources) != first.seal.as_ref().map(|s| &s.sources) {
            return Err("the seals belong to two moves".into());
        }
        if !seal.continues.values().any(|l| l == log) {
            return Err(format!("the {} log's seal does not name {log}", fold.log));
        }
        if fold.log == log {
            return Err(format!("the {log} log cannot continue itself"));
        }
        for (kind, to) in &seal.continues {
            if to != log {
                continue;
            }
            let Some(records) = fold.records.get(kind) else {
                continue;
            };
            if let Some(other) = kinds.insert(kind, &fold.log) {
                return Err(format!("{kind} continues from both {other} and {}", fold.log));
            }
            for (id, held) in records {
                changes.push(Change {
                    kind: kind.clone(),
                    version: held.version,
                    id: id.clone(),
                    before: None,
                    after: Some(held.value.clone()),
                    extra: Default::default(),
                });
            }
        }
        for (key, seq) in &fold.keys {
            keys.entry(key.clone()).or_insert(EntryRef {
                log: fold.log.clone(),
                seq: *seq,
            });
        }
        from.push(Source {
            log: fold.log.clone(),
            seq: sealed.seq,
            checkpoint: seal.checkpoint.clone(),
        });
        at_ms = at_ms.max(sealing.at_ms);
    }
    changes.sort_by(|a, b| (&a.kind, &a.id).cmp(&(&b.kind, &b.id)));
    let header = Header {
        log: log.into(),
        seq: 1,
        writer: first.writer.clone(),
        at_ms,
        module: first.module.clone(),
        intent: Intent {
            op: "start".into(),
            ..Default::default()
        },
    };
    let mut entry = Entry::new(header, changes, None);
    entry.start = Some(Start {
        from,
        keys,
        extra: Default::default(),
    });
    apply(&mut Checkpoint::empty(log), &entry, hash)?;
    Ok(entry)
}

fn fold_hash(fold: &Checkpoint, hash: Hash) -> Result<String, String> {
    serde_json::to_value(fold)
        .map(|v| hash(&v))
        .map_err(|e| format!("the fold does not serialize: {e}"))
}

fn check_seal(fold: &Checkpoint, entry: &Entry, seal: &Seal, hash: Hash) -> Result<(), String> {
    if !entry.changes.is_empty() || entry.reverts.is_some() || entry.intent.key.is_some() {
        return Err("a seal changes no record, reverts nothing, and holds no key".into());
    }
    if let Some((kind, _)) = seal.continues.iter().find(|(_, log)| seal.sources.contains(log)) {
        return Err(format!("the seal continues {kind} in a log the move seals"));
    }
    if !seal.sources.contains(&fold.log) || !seal.sources.is_sorted() {
        return Err(format!("the seal's sources ({}) are not in order with the {} log among them", seal.sources.join(", "), fold.log));
    }
    if let Some(kind) = fold.records.keys().find(|k| !seal.continues.contains_key(*k)) {
        return Err(format!("the seal names no log that continues {kind}"));
    }
    let at = fold_hash(fold, hash)?;
    if seal.checkpoint != at {
        return Err(format!(
            "the seal names the fold {}, and the fold before it is {at}",
            seal.checkpoint
        ));
    }
    Ok(())
}

/// On an error the fold is unchanged.
pub fn apply(fold: &mut Checkpoint, entry: &Entry, hash: Hash) -> Result<(), String> {
    if let Some(sealed) = &fold.sealed {
        return Err(sealed.refusal(&fold.log));
    }
    if entry.start.is_some()
        && (fold.seq != 0 || entry.seq != 1 || entry.seal.is_some() || entry.reverts.is_some() || entry.intent.key.is_some())
    {
        return Err("a start is a log's first entry, with no seal, revert, or key".into());
    }
    if let Some(seal) = &entry.seal {
        check_seal(fold, entry, seal, hash)?;
        fold.sealed = Some(Sealed {
            seq: entry.seq,
            seal: seal.clone(),
        });
        fold.seq = entry.seq;
        return Ok(());
    }
    for c in &entry.changes {
        let held = fold.get(&c.kind, &c.id).map(|h| hash(&h.value));
        if held != c.before {
            return Err(format!(
                "{} {} is {} in the fold, and the entry expects {}",
                c.kind,
                c.id,
                held.as_deref().unwrap_or("absent"),
                c.before.as_deref().unwrap_or("absent"),
            ));
        }
    }
    if let Some(seq) = entry.intent.key.as_ref().and_then(|k| fold.keys.get(k)) {
        return Err(format!("its key landed in entry {seq}"));
    }
    for c in &entry.changes {
        let records = fold.records.entry(c.kind.clone()).or_default();
        match &c.after {
            Some(value) => records.insert(
                c.id.clone(),
                Held {
                    version: c.version,
                    value: value.clone(),
                },
            ),
            None => records.remove(&c.id),
        };
        if records.is_empty() {
            fold.records.remove(&c.kind);
        }
    }
    if let Some(key) = &entry.intent.key {
        fold.keys.insert(key.clone(), entry.seq);
    }
    for key in entry.start.iter().flat_map(|s| s.keys.keys()) {
        fold.keys.insert(key.clone(), entry.seq);
    }
    fold.seq = entry.seq;
    Ok(())
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(JsonSchema))]
pub struct Stored {
    pub seq: u64,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(JsonSchema))]
pub struct Quarantined {
    pub seq: u64,
    pub reason: String,
}

pub fn read_entry(log: &str, stored: &Stored) -> Result<Entry, transit_version::Refusal> {
    let value: Value = serde_json::from_str(&stored.text).map_err(|e| format!("not JSON: {e}"))?;
    if value.get("kind").and_then(Value::as_str) != Some(EntryKind::KIND) {
        return Err(format!("not a {} document", EntryKind::KIND).into());
    }
    let found = value
        .get("schema_version")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    if found != u64::from(ENTRY_VERSION) {
        return Err(transit_version::refused(
            EntryKind::KIND,
            found as u32,
            ENTRY_VERSION,
        ));
    }
    let entry: Entry = serde_json::from_value(value).map_err(|e| format!("not an entry: {e}"))?;
    if entry.log != log {
        return Err(format!("an entry of the {} log, not the {log} log", entry.log).into());
    }
    if entry.seq != stored.seq {
        return Err(format!(
            "the entry says seq {}, and its key says {}",
            entry.seq, stored.seq
        )
        .into());
    }
    Ok(entry)
}

#[derive(Debug, Clone, PartialEq)]
pub struct Folded {
    pub fold: Checkpoint,
    pub quarantined: Vec<Quarantined>,
}

pub fn fold(start: Checkpoint, entries: &[Stored], hash: Hash) -> Result<Folded, String> {
    let mut fold = start;
    let mut quarantined = Vec::new();
    for stored in entries {
        if stored.seq <= fold.seq {
            return Err(format!(
                "entry {} comes after entry {}: the entries are not in order",
                stored.seq, fold.seq
            ));
        }
        let log = fold.log.clone();
        match read_entry(&log, stored).and_then(|e| apply(&mut fold, &e, hash).map_err(Into::into))
        {
            Ok(()) => {}
            Err(reason) => quarantined.push(Quarantined {
                seq: stored.seq,
                reason: reason.message,
            }),
        }
        fold.seq = stored.seq;
    }
    Ok(Folded { fold, quarantined })
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(JsonSchema))]
pub struct RevertState {
    pub kind: String,
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub now: Option<Held>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prior: Option<Held>,
}

/// For a kind whose merge would bring the state before back over the revert
/// (D-193).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(JsonSchema))]
pub struct Written {
    pub kind: String,
    pub id: String,
    pub version: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub after: Option<Value>,
}

pub fn revert_states(
    before: &Checkpoint,
    head: &Checkpoint,
    entry: &Entry,
    hash: Hash,
) -> Result<Vec<RevertState>, String> {
    let mut out = Vec::new();
    for c in &entry.changes {
        let now = head.get(&c.kind, &c.id);
        if now.map(|h| hash(&h.value)) != c.after.as_ref().map(|v| hash(v)) {
            return Err(format!(
                "{} {} changed after entry {}: a person decides what it becomes",
                c.kind, c.id, entry.seq
            ));
        }
        let prior = before.get(&c.kind, &c.id);
        if prior.map(|h| hash(&h.value)) != c.before {
            return Err(format!(
                "{} {}: the fold before entry {} does not match the entry",
                c.kind, c.id, entry.seq
            ));
        }
        out.push(RevertState {
            kind: c.kind.clone(),
            id: c.id.clone(),
            now: now.cloned(),
            prior: prior.cloned(),
        });
    }
    Ok(out)
}

pub fn revert_with(
    states: &[RevertState],
    written: &[Written],
    hash: Hash,
) -> Result<Vec<Change>, String> {
    for w in written {
        if !states.iter().any(|s| s.kind == w.kind && s.id == w.id) {
            return Err(format!(
                "{} {} is not a record the revert writes back",
                w.kind, w.id
            ));
        }
    }
    let mut out = Vec::new();
    for s in states {
        let to = match written.iter().find(|w| w.kind == s.kind && w.id == s.id) {
            Some(w) => w.after.clone().map(|value| Held {
                version: w.version,
                value,
            }),
            None => s.prior.clone(),
        };
        let same = match (&to, &s.now) {
            (Some(t), Some(n)) => t.version == n.version && hash(&t.value) == hash(&n.value),
            (None, None) => true,
            _ => false,
        };
        if same {
            continue;
        }
        out.push(Change {
            kind: s.kind.clone(),
            version: to.as_ref().or(s.now.as_ref()).map_or(0, |h| h.version),
            id: s.id.clone(),
            before: s.now.as_ref().map(|h| hash(&h.value)),
            after: to.map(|h| h.value),
            extra: Default::default(),
        });
    }
    Ok(out)
}

/// The states a revert of `entry`, an entry of the sealed log `sealed`,
/// writes back in `head`, the log that continues its kinds. `before` is
/// the sealed log's fold before the entry. A record changed since the
/// entry, before the seal or after the start, refuses it.
pub fn revert_sealed_states(
    before: &Checkpoint,
    sealed: &Checkpoint,
    head: &Checkpoint,
    entry: &Entry,
    hash: Hash,
) -> Result<Vec<RevertState>, String> {
    let Some(s) = &sealed.sealed else {
        return Err(format!("the {} log is not sealed: revert entry {} there", sealed.log, entry.seq));
    };
    if entry.log != sealed.log || entry.seq >= s.seq {
        return Err(format!("entry {} is not an entry of the {} log before its seal", entry.seq, sealed.log));
    }
    for c in &entry.changes {
        match s.seal.continues.get(&c.kind) {
            Some(to) if *to == head.log => {}
            Some(to) => {
                return Err(format!(
                    "{} continues in the {to} log, not the {} log: entry {} changed kinds that two logs hold now",
                    c.kind, head.log, entry.seq
                ))
            }
            None => return Err(format!("the seal names no log that continues {}", c.kind)),
        }
    }
    revert_states(before, head, entry, hash)
}

/// A record that the entry created leaves the fold.
pub fn revert(
    before: &Checkpoint,
    head: &Checkpoint,
    entry: &Entry,
    hash: Hash,
) -> Result<Vec<Change>, String> {
    revert_with(&revert_states(before, head, entry, hash)?, &[], hash)
}

/// The log that continues a sealed one, from `start`.
pub struct Continuing<'a> {
    pub start: Checkpoint,
    pub entries: &'a [Stored],
}

#[derive(Debug, Clone, PartialEq)]
pub struct Reverted {
    pub entry: Entry,
    pub states: Vec<RevertState>,
}

/// The entry `header` that reverts entry `target` of `log`, folded from
/// `start` over `entries`. `written` is what a kind writes back in place
/// of the prior states. A sealed log's entry is reverted in the log that
/// continues it (`into`).
#[allow(clippy::too_many_arguments)]
pub fn revert_entry(
    log: &str,
    start: Checkpoint,
    entries: &[Stored],
    target: u64,
    header: Header,
    written: &[Written],
    into: Option<Continuing>,
    hash: Hash,
) -> Result<Reverted, transit_version::Refusal> {
    if target <= start.seq {
        return Err(format!(
            "entry {target} is not after the checkpoint at {}",
            start.seq
        )
        .into());
    }
    let at = entries
        .iter()
        .position(|e| e.seq == target)
        .ok_or_else(|| format!("entry {target} is not in the entries given"))?;
    let before = fold(start.clone(), &entries[..at], hash)?;
    if before.fold.seq != target - 1 {
        return Err(format!(
            "the entries before {target} end at {}: the log has a gap",
            before.fold.seq
        )
        .into());
    }
    let head = fold(start, entries, hash)?;
    if let Some(q) = head.quarantined.iter().find(|q| q.seq == target) {
        return Err(format!(
            "entry {target} is quarantined ({}): it changed nothing to revert",
            q.reason
        )
        .into());
    }
    let entry = read_entry(log, &entries[at])?;
    let (states, reverts, pin) = match into {
        None => {
            if let Some(sealed) = &head.fold.sealed {
                return Err(format!(
                    "{}: the revert is written in the log that continues it (`into`)",
                    sealed.refusal(log)
                )
                .into());
            }
            if header.seq != head.fold.seq + 1 {
                return Err(format!(
                    "the entry's seq is {}, and the log's head is {}",
                    header.seq, head.fold.seq
                )
                .into());
            }
            let states = revert_states(&before.fold, &head.fold, &entry, hash)?;
            (states, Some(target), None)
        }
        Some(into) => {
            let into_log = into.start.log.clone();
            let now = fold(into.start, into.entries, hash)?;
            if header.log != into_log || header.seq != now.fold.seq + 1 {
                return Err(format!(
                    "the entry is {} {}, and the log that continues it is {} at {}",
                    header.log, header.seq, into_log, now.fold.seq
                )
                .into());
            }
            let states =
                revert_sealed_states(&before.fold, &head.fold, &now.fold, &entry, hash)?;
            let pin = EntryPin::of(log, &entries[at], hash)?;
            (states, None, Some(pin))
        }
    };
    let changes = revert_with(&states, written, hash)?;
    if changes.is_empty() {
        return Err(format!("entry {target} changed no record").into());
    }
    let mut out = Entry::new(header, changes, reverts);
    out.reverts_sealed = pin;
    Ok(Reverted { entry: out, states })
}

pub fn split(document: &Value, field: &str) -> Result<BTreeMap<String, Value>, String> {
    match document.get(field) {
        Some(Value::Object(map)) => Ok(map.iter().map(|(k, v)| (k.clone(), v.clone())).collect()),
        Some(Value::Array(items)) => items
            .iter()
            .map(|item| match item.get("id").and_then(Value::as_str) {
                Some(id) => Ok((id.to_string(), item.clone())),
                None => Err(format!("a record in {field} has no id")),
            })
            .collect(),
        None => Ok(BTreeMap::new()),
        Some(_) => Err(format!("{field} is not a collection")),
    }
}

pub fn join(
    template: Value,
    field: &str,
    records: &BTreeMap<String, Value>,
    as_array: bool,
) -> Value {
    let mut doc = template;
    let collection = if as_array {
        Value::Array(records.values().cloned().collect())
    } else {
        Value::Object(
            records
                .iter()
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect(),
        )
    };
    if let Value::Object(map) = &mut doc {
        map.insert(field.into(), collection);
    }
    doc
}

/// The document with its collection emptied, which keeps its tags and the
/// fields this build does not know, is recorded under this id.
pub const DOCUMENT_ID: &str = "document";

pub fn document_records(
    document: &Value,
    field: &str,
    record_kind: &str,
    document_kind: &str,
    version: u32,
) -> Result<Vec<KindRecords>, String> {
    let records = split(document, field)?;
    let mut rest = document.clone();
    if let Value::Object(map) = &mut rest {
        let empty = match map.get(field) {
            Some(Value::Array(_)) => Value::Array(Vec::new()),
            _ => Value::Object(Default::default()),
        };
        map.insert(field.into(), empty);
    }
    Ok(vec![
        KindRecords {
            kind: record_kind.into(),
            version,
            records,
        },
        KindRecords {
            kind: document_kind.into(),
            version,
            records: [(DOCUMENT_ID.to_string(), rest)].into(),
        },
    ])
}

pub fn assemble<T>(
    template: Value,
    document: Option<&Held>,
    field: &str,
    records: &BTreeMap<String, Held>,
    as_array: bool,
) -> Result<T, String>
where
    T: serde::de::DeserializeOwned + transit_version::Versioned,
{
    let template = match document {
        Some(held) if held.version != T::READS => {
            return Err(format!(
                "the document's own record: {}",
                transit_version::refused(T::KIND, held.version, T::READS)
            ))
        }
        Some(held) => held.value.clone(),
        None => template,
    };
    for (id, held) in records {
        if held.version != T::READS {
            return Err(format!(
                "record {id}: {}",
                transit_version::refused(T::KIND, held.version, T::READS)
            ));
        }
    }
    let values: BTreeMap<String, Value> = records
        .iter()
        .map(|(k, h)| (k.clone(), h.value.clone()))
        .collect();
    serde_json::from_value(join(template, field, &values, as_array))
        .map_err(|e| format!("the records do not make a {} document: {e}", T::KIND))
}

#[cfg(test)]
mod tests {
    //! Pins the log (D-190):
    //!
    //! 1. Folding the entries of a sequence of writes gives the records of
    //!    the last write.
    //! 2. A write that changes nothing gives no entry. A write whose key
    //!    landed gives the entry that holds it.
    //! 3. `apply` is all or none, and a stale `before` applies nothing.
    //! 4. A fold from a checkpoint equals the fold from the start.
    //! 5. An entry that does not read or apply is quarantined, and the fold
    //!    goes on.
    //! 6. A revert writes back the states before, or what the kind writes in
    //!    their place. A record the entry created leaves the fold, and a
    //!    record that a later entry changed refuses it.
    //! 7. One entry may change records of two kinds.
    //! 8. `split` and `join` are inverse over a collection, and a
    //!    document's fields outside its collection survive its
    //!    records and its assembly.
    //! 9. A write overlaps the entries that its writer did not read exactly
    //!    when one of them changed a record that the write changes.
    //! 10. A fold stops at the seal: every entry after it is quarantined,
    //!     and the records and keys stay as they were at the seal, from
    //!     the start or from a checkpoint.
    //! 11. A seal applies only over the fold it names, with a log that
    //!     continues each kind the fold holds, never the log it seals, and
    //!     with no change, revert, or key.
    //! 12. A start entry holds exactly the moved kinds' records of the
    //!     sealed folds, and every key they held, for any log and any split
    //!     of its kinds. Two processes write the same bytes.
    //! 13. A resend whose key landed before the seal lands nothing after it.
    //! 14. A merge after the split that undoes it gives the same records
    //!     and the same keys.
    //! 15. A revert across a seal writes back what the revert before the
    //!     seal would have, or is refused as it would have been, and a
    //!     record changed after the start refuses it.
    use super::*;
    use proptest::prelude::*;
    use serde_json::json;

    fn hash(v: &Value) -> String {
        serde_json::to_string(v).unwrap()
    }

    fn header(seq: u64, key: Option<&str>) -> Header {
        Header {
            log: "stops".into(),
            seq,
            writer: "w".into(),
            at_ms: seq,
            module: "cap-log@test".into(),
            intent: Intent {
                op: "test".into(),
                key: key.map(String::from),
                ..Default::default()
            },
        }
    }

    fn stops(records: &[(&str, Value)]) -> KindRecords {
        KindRecords {
            kind: "stop".into(),
            version: 1,
            records: records
                .iter()
                .map(|(k, v)| (k.to_string(), v.clone()))
                .collect(),
        }
    }

    fn requests(records: &[(&str, Value)]) -> KindRecords {
        KindRecords {
            kind: "stop_request".into(),
            version: 1,
            records: records
                .iter()
                .map(|(k, v)| (k.to_string(), v.clone()))
                .collect(),
        }
    }

    fn stored(e: &Entry) -> Stored {
        Stored {
            seq: e.seq,
            text: serde_json::to_string(e).unwrap(),
        }
    }

    fn write(fold: &mut Checkpoint, next: &[KindRecords], key: Option<&str>) -> Option<Entry> {
        match compose(fold, header(fold.seq + 1, key), next, &hash) {
            Composed::Entry(e) => {
                apply(fold, &e, &hash).unwrap();
                Some(e)
            }
            _ => None,
        }
    }

    fn records_of(fold: &Checkpoint, kind: &str) -> BTreeMap<String, Value> {
        fold.records
            .get(kind)
            .map(|m| {
                m.iter()
                    .map(|(k, h)| (k.clone(), h.value.clone()))
                    .collect()
            })
            .unwrap_or_default()
    }

    fn doc() -> impl Strategy<Value = BTreeMap<String, Value>> {
        proptest::collection::btree_map("s[0-4]", (0u8..4).prop_map(|n| json!({"events": n})), 0..5)
    }

    proptest! {
        #![proptest_config(ProptestConfig::with_cases(256))]

        /// Properties 1 and 4.
        #[test]
        fn the_fold_is_the_last_write_from_anywhere(writes in proptest::collection::vec(doc(), 1..8), cut in 0usize..8) {
            let mut live = Checkpoint::empty("stops");
            let mut log = Vec::new();
            for w in &writes {
                let next = KindRecords { kind: "stop".into(), version: 1, records: w.clone() };
                if let Some(e) = write(&mut live, &[next], None) {
                    log.push(stored(&e));
                }
            }
            let folded = fold(Checkpoint::empty("stops"), &log, &hash).unwrap();
            prop_assert!(folded.quarantined.is_empty());
            prop_assert_eq!(&records_of(&folded.fold, "stop"), writes.last().unwrap());
            prop_assert_eq!(&folded.fold, &live);
            let cut = cut.min(log.len());
            let at = fold(Checkpoint::empty("stops"), &log[..cut], &hash).unwrap().fold;
            prop_assert_eq!(fold(at, &log[cut..], &hash).unwrap().fold, live);
        }

        /// Property 9.
        #[test]
        fn a_write_overlaps_only_through_a_record_it_changes(
            start in doc(),
            others in proptest::collection::vec(doc(), 0..4),
            mine in doc(),
        ) {
            let mut fold = Checkpoint::empty("stops");
            write(&mut fold, &[stops(&start.iter().map(|(k, v)| (k.as_str(), v.clone())).collect::<Vec<_>>())], None);
            let read = fold.clone();
            let mut unread = Vec::new();
            for o in &others {
                let next = KindRecords { kind: "stop".into(), version: 1, records: o.clone() };
                if let Some(e) = write(&mut fold, &[next], None) {
                    unread.push(e);
                }
            }
            let next = KindRecords { kind: "stop".into(), version: 1, records: mine.clone() };
            let ours = changes(&read, std::slice::from_ref(&next), &hash);
            let expected = ours.iter().find_map(|c| {
                unread.iter().rev().find(|e| e.changes.iter().any(|u| u.id == c.id)).map(|e| (c.id.clone(), e.seq))
            });
            let got = overlap(&ours, &unread).map(|o| (o.id, o.seq));
            prop_assert_eq!(got, expected);
        }

        /// Property 8.
        #[test]
        fn split_and_join_are_inverse(records in doc()) {
            let template = json!({"kind": "stops", "schema_version": 1});
            let doc = join(template.clone(), "stops", &records, false);
            prop_assert_eq!(&split(&doc, "stops").unwrap(), &records);
            let as_array: BTreeMap<String, Value> = records.iter().map(|(k, v)| {
                let mut v = v.clone();
                v["id"] = json!(k);
                (k.clone(), v)
            }).collect();
            let doc = join(template, "records", &as_array, true);
            prop_assert_eq!(split(&doc, "records").unwrap(), as_array);
        }
    }

    fn continues(fold: &Checkpoint, to: &str) -> BTreeMap<String, String> {
        fold.records
            .keys()
            .chain(std::iter::once(&"stop".to_string()))
            .map(|k| (k.clone(), to.to_string()))
            .collect()
    }

    proptest! {
        #![proptest_config(ProptestConfig::with_cases(128))]

        /// Property 10.
        #[test]
        fn a_fold_stops_at_the_seal(
            writes in proptest::collection::vec(doc(), 0..6),
            after in proptest::collection::vec(doc(), 1..4),
            cut in 0usize..8,
        ) {
            let mut live = Checkpoint::empty("stops");
            let mut log = Vec::new();
            for (i, w) in writes.iter().enumerate() {
                let next = KindRecords { kind: "stop".into(), version: 1, records: w.clone() };
                if let Some(e) = write(&mut live, &[next], Some(&format!("k{i}"))) {
                    log.push(stored(&e));
                }
            }
            let at_seal = live.clone();
            let sealing = seal(&live, header(live.seq + 1, None), continues(&live, "stops-2"), "sha256:table", &hash).unwrap();
            apply(&mut live, &sealing, &hash).unwrap();
            log.push(stored(&sealing));
            let mut ghost = at_seal.clone();
            for w in &after {
                let next = KindRecords { kind: "stop".into(), version: 1, records: w.clone() };
                if let Composed::Entry(e) = compose(&ghost, header(ghost.seq + 1, None), &[next], &hash) {
                    apply(&mut ghost, &e, &hash).unwrap();
                    log.push(Stored { seq: log.len() as u64 + 1, text: serde_json::to_string(&Entry { seq: log.len() as u64 + 1, ..e }).unwrap() });
                }
            }
            let folded = fold(Checkpoint::empty("stops"), &log, &hash).unwrap();
            let after_seal: Vec<u64> = log.iter().map(|s| s.seq).filter(|s| *s > sealing.seq).collect();
            prop_assert_eq!(folded.quarantined.iter().map(|q| q.seq).collect::<Vec<_>>(), after_seal);
            prop_assert!(folded.quarantined.iter().all(|q| q.reason.contains("stops-2")));
            prop_assert_eq!(&folded.fold.records, &at_seal.records);
            prop_assert_eq!(&folded.fold.keys, &at_seal.keys);
            prop_assert_eq!(folded.fold.sealed.as_ref().map(|s| s.seq), Some(sealing.seq));
            let cut = cut.min(log.len());
            let from = fold(Checkpoint::empty("stops"), &log[..cut], &hash).unwrap().fold;
            let resumed = fold(from, &log[cut..], &hash).unwrap().fold;
            prop_assert_eq!(resumed, folded.fold);
        }
    }

    fn seal_to(fold: &mut Checkpoint, continues: BTreeMap<String, String>) -> Entry {
        let e = seal(fold, header(fold.seq + 1, None), continues, "sha256:t", &hash).unwrap();
        let e = Entry { log: fold.log.clone(), ..e };
        apply(fold, &e, &hash).unwrap();
        e
    }

    fn seal_move_to(fold: &mut Checkpoint, continues: BTreeMap<String, String>, sources: &[String]) -> Entry {
        let e = seal_move(fold, header(fold.seq + 1, None), continues, sources, "sha256:t", &hash).unwrap();
        let e = Entry { log: fold.log.clone(), ..e };
        apply(fold, &e, &hash).unwrap();
        e
    }

    fn started(log: &str, sources: &[(Checkpoint, Entry)]) -> Checkpoint {
        let e = start(log, sources, &hash).unwrap();
        let again: Vec<(Checkpoint, Entry)> = sources.iter().rev().cloned().collect();
        assert_eq!(
            serde_json::to_string(&start(log, &again, &hash).unwrap()).unwrap(),
            serde_json::to_string(&e).unwrap(),
            "the same bytes from any order"
        );
        fold(Checkpoint::empty(log), &[stored(&e)], &hash).unwrap().fold
    }

    fn of_kinds(fold: &Checkpoint, kinds: &[&str]) -> Records {
        fold.records
            .iter()
            .filter(|(k, _)| kinds.contains(&k.as_str()))
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect()
    }

    proptest! {
        #![proptest_config(ProptestConfig::with_cases(128))]

        /// Properties 12, 13, and 14.
        #[test]
        fn a_split_and_its_merge_keep_every_record_and_key(
            writes in proptest::collection::vec((doc(), doc()), 1..6),
            requests_leave in any::<bool>(),
        ) {
            let mut source = Checkpoint::empty("stops");
            for (i, (s, r)) in writes.iter().enumerate() {
                let next = [
                    KindRecords { kind: "stop".into(), version: 1, records: s.clone() },
                    KindRecords { kind: "stop_request".into(), version: 1, records: r.clone() },
                ];
                write(&mut source, &next, Some(&format!("tablet/{i}")));
            }
            let before = source.clone();
            let (stay, leave) = if requests_leave { ("stops-2", "requests") } else { ("stops-2", "stops-2") };
            let split: BTreeMap<String, String> =
                [("stop".to_string(), stay.to_string()), ("stop_request".to_string(), leave.to_string())].into();
            let sealing = seal_to(&mut source, split);
            let sources = [(source.clone(), sealing)];
            let mut a = started("stops-2", &sources);
            let a_kinds: &[&str] = if requests_leave { &["stop"] } else { &["stop", "stop_request"] };
            prop_assert_eq!(&a.records, &of_kinds(&before, a_kinds));
            prop_assert_eq!(a.keys.keys().collect::<Vec<_>>(), before.keys.keys().collect::<Vec<_>>());
            for key in before.keys.keys() {
                let resend = compose(&a, Header { log: "stops-2".into(), ..header(a.seq + 1, Some(key)) },
                    &[stops(&[("Z", json!(9))])], &hash);
                prop_assert_eq!(resend, Composed::Landed(1));
            }
            let mut merge_sources = Vec::new();
            let back: BTreeMap<String, String> =
                [("stop".to_string(), "stops-3".to_string()), ("stop_request".to_string(), "stops-3".to_string())].into();
            let moved: Vec<String> = if requests_leave {
                vec!["requests".into(), "stops-2".into()]
            } else {
                vec!["stops-2".into()]
            };
            let a_seal = seal_move_to(&mut a, back.clone(), &moved);
            merge_sources.push((a, a_seal));
            if requests_leave {
                let mut b = started("requests", &sources);
                prop_assert_eq!(&b.records, &of_kinds(&before, &["stop_request"]));
                let b_seal = seal_move_to(&mut b, back, &moved);
                merge_sources.push((b, b_seal));
            }
            let merged = started("stops-3", &merge_sources);
            prop_assert_eq!(&merged.records, &before.records);
            prop_assert_eq!(merged.keys.keys().collect::<Vec<_>>(), before.keys.keys().collect::<Vec<_>>());
        }
    }

    proptest! {
        #![proptest_config(ProptestConfig::with_cases(128))]

        /// Property 15.
        #[test]
        fn a_revert_across_a_seal_is_the_revert_before_it(
            writes in proptest::collection::vec(doc(), 1..6),
            pick in 0usize..6,
        ) {
            let mut source = Checkpoint::empty("stops");
            let mut log = Vec::new();
            let mut folds = vec![source.clone()];
            for w in &writes {
                let next = KindRecords { kind: "stop".into(), version: 1, records: w.clone() };
                if let Some(e) = write(&mut source, &[next], None) {
                    log.push(e);
                    folds.push(source.clone());
                }
            }
            prop_assume!(!log.is_empty());
            let at = pick % log.len();
            let target = &log[at];
            let before = &folds[at];
            let here = revert(before, &source, target, &hash);
            let sealing = seal_to(&mut source, [("stop".into(), "stops-2".into())].into());
            let head = started("stops-2", &[(source.clone(), sealing)]);
            let there = revert_sealed_states(before, &source, &head, target, &hash)
                .and_then(|states| revert_with(&states, &[], &hash));
            prop_assert_eq!(here.is_ok(), there.is_ok());
            if let (Ok(here), Ok(there)) = (here, there) {
                let mut a = source.clone();
                a.sealed = None;
                let next = header(a.seq + 1, None);
                apply(&mut a, &Entry::new(next, here, Some(target.seq)), &hash).unwrap();
                let mut b = head.clone();
                apply(&mut b, &Entry::new(Header { log: "stops-2".into(), ..header(2, None) }, there, None), &hash).unwrap();
                prop_assert_eq!(a.records, b.records);
            }
        }
    }

    #[test]
    fn a_revert_across_a_seal_is_refused_after_a_change_in_the_log_that_continues_it() {
        let mut source = Checkpoint::empty("stops");
        let before = source.clone();
        let e = write(&mut source, &[stops(&[("A", json!(1))])], None).unwrap();
        let sealing = seal_to(&mut source, [("stop".into(), "stops-2".into())].into());
        let mut head = started("stops-2", &[(source.clone(), sealing)]);
        assert!(revert_sealed_states(&before, &source, &head, &e, &hash).is_ok());
        let Composed::Entry(later) = compose(
            &head,
            Header { log: "stops-2".into(), ..header(2, None) },
            &[stops(&[("A", json!(2))])],
            &hash,
        ) else {
            panic!()
        };
        apply(&mut head, &later, &hash).unwrap();
        let refused = revert_sealed_states(&before, &source, &head, &e, &hash).unwrap_err();
        assert!(refused.contains("a person decides"), "{refused}");
        let elsewhere = Checkpoint::empty("notes-2");
        let refused = revert_sealed_states(&before, &source, &elsewhere, &e, &hash).unwrap_err();
        assert!(refused.contains("not the notes-2 log"), "{refused}");
    }

    #[test]
    fn a_start_is_refused_unless_every_source_is_sealed_toward_it() {
        let mut open = Checkpoint::empty("stops");
        write(&mut open, &[stops(&[("A", json!(1))])], None);
        let tail = open.clone();
        let unsealed = Entry::new(header(1, None), Vec::new(), None);
        assert!(start("stops-2", &[(tail, unsealed)], &hash).unwrap_err().contains("not sealed"));

        let mut a = open.clone();
        let a_seal = seal_to(&mut a, [("stop".into(), "stops-2".into())].into());
        assert!(start("elsewhere", &[(a.clone(), a_seal.clone())], &hash)
            .unwrap_err()
            .contains("does not name elsewhere"));

        let mut b = Checkpoint::empty("plans");
        write(&mut b, &[stops(&[("B", json!(2))])], None);
        let b_seal = seal_to(&mut b, [("stop".into(), "stops-2".into())].into());
        assert!(start("stops-2", &[(a.clone(), a_seal.clone()), (b.clone(), b_seal)], &hash)
            .unwrap_err()
            .contains("two moves"));
        let both = vec!["plans".to_string(), "stops".to_string()];
        let mut a2 = open.clone();
        let a2_seal = seal_move_to(&mut a2, [("stop".into(), "stops-2".into())].into(), &both);
        let mut b2 = Checkpoint::empty("plans");
        write(&mut b2, &[stops(&[("B", json!(2))])], None);
        let b2_seal = seal_move_to(&mut b2, [("stop".into(), "stops-2".into())].into(), &both);
        assert!(start("stops-2", &[(a2, a2_seal), (b2, b2_seal)], &hash)
            .unwrap_err()
            .contains("from both"));

        let mut c = Checkpoint::empty("notes");
        let c_seal = seal(&c, Header { log: "notes".into(), ..header(1, None) }, [("note".into(), "stops-2".into())].into(), "sha256:other", &hash).unwrap();
        apply(&mut c, &c_seal, &hash).unwrap();
        assert!(start("stops-2", &[(a, a_seal), (c, c_seal)], &hash)
            .unwrap_err()
            .contains("two kind tables"));
    }

    #[test]
    fn a_start_is_only_a_logs_first_entry() {
        let mut fold = Checkpoint::empty("stops");
        write(&mut fold, &[stops(&[("A", json!(1))])], None);
        let sealing = seal_to(&mut fold, [("stop".into(), "stops-2".into())].into());
        let e = start("stops-2", &[(fold, sealing)], &hash).unwrap();
        let mut later = Checkpoint::empty("stops-2");
        later.seq = 3;
        assert!(apply(&mut later, &Entry { seq: 4, ..e.clone() }, &hash).unwrap_err().contains("first entry"));
        assert_eq!(read_entry("stops-2", &stored(&e)).unwrap(), e);
    }

    /// Property 11.
    #[test]
    fn a_seal_applies_only_over_the_fold_it_names() {
        let mut fold = Checkpoint::empty("stops");
        write(
            &mut fold,
            &[
                stops(&[("A", json!(1))]),
                requests(&[("R", json!(1))]),
            ],
            None,
        );
        let split: BTreeMap<String, String> = [
            ("stop".to_string(), "stops-2".to_string()),
            ("stop_request".to_string(), "requests".to_string()),
        ]
        .into();
        let good = seal(&fold, header(2, None), split.clone(), "sha256:t", &hash).unwrap();
        let refused = |e: &Entry| {
            let mut f = fold.clone();
            let err = apply(&mut f, e, &hash).unwrap_err();
            assert_eq!(f, fold, "all or none");
            err
        };

        let mut stale = good.clone();
        stale.seal.as_mut().unwrap().checkpoint = "sha256:other".into();
        assert!(refused(&stale).contains("names the fold"));

        let mut orphan = good.clone();
        orphan.seal.as_mut().unwrap().continues.remove("stop_request");
        assert!(refused(&orphan).contains("stop_request"));

        let mut itself = good.clone();
        itself
            .seal
            .as_mut()
            .unwrap()
            .continues
            .insert("stop".into(), "stops".into());
        assert!(refused(&itself).contains("in a log the move seals"));

        let mut keyed = good.clone();
        keyed.intent.key = Some("k".into());
        assert!(refused(&keyed).contains("no key"));

        let mut f = fold.clone();
        apply(&mut f, &good, &hash).unwrap();
        let again = seal(&f, header(3, None), split, "sha256:t", &hash).unwrap_err();
        assert!(again.contains("sealed at entry 2"), "{again}");
        assert!(again.contains("requests and stops-2"), "{again}");
        assert_eq!(read_entry("stops", &stored(&good)).unwrap(), good);
    }

    #[test]
    fn a_sealed_fold_takes_no_write() {
        let mut fold = Checkpoint::empty("stops");
        write(&mut fold, &[stops(&[("A", json!(1))])], None);
        let s = seal(&fold, header(2, None), continues(&fold, "stops-2"), "sha256:t", &hash).unwrap();
        apply(&mut fold, &s, &hash).unwrap();
        let w = Write {
            checkpoint: Some(serde_json::to_value(&fold).unwrap()),
            header: header(3, None),
            unread: Vec::new(),
            references: None,
            read: None,
            now: None,
            today: None,
        };
        let refused = receive(&w, &[stops(&[("A", json!(2))])], &hash, &|e| {
            serde_json::to_string(e).map_err(|e| e.to_string())
        })
        .unwrap_err();
        assert!(refused.message.contains("continues it"), "{}", refused.message);
    }

    #[test]
    fn nothing_changed_is_no_entry_and_a_key_lands_once() {
        let mut fold = Checkpoint::empty("stops");
        let next = [stops(&[("A", json!({"e": 1}))])];
        let first = write(&mut fold, &next, Some("device-1/42")).expect("an entry");
        assert_eq!(
            compose(&fold, header(2, None), &next, &hash),
            Composed::Unchanged
        );
        let other = [stops(&[("A", json!({"e": 2}))])];
        assert_eq!(
            compose(&fold, header(2, Some("device-1/42")), &other, &hash),
            Composed::Landed(first.seq),
            "the resend lands once"
        );
        assert!(matches!(
            compose(&fold, header(2, Some("device-1/43")), &other, &hash),
            Composed::Entry(_)
        ));
    }

    #[test]
    fn another_record_changed_meanwhile_is_no_overlap() {
        let mut fold = Checkpoint::empty("stops");
        write(
            &mut fold,
            &[stops(&[("A", json!(1)), ("B", json!(1))])],
            None,
        );
        let read = fold.clone();
        let theirs = write(
            &mut fold,
            &[stops(&[("A", json!(1)), ("B", json!(2))])],
            None,
        )
        .unwrap();
        let mine = changes(&read, &[stops(&[("A", json!(5)), ("B", json!(1))])], &hash);
        assert_eq!(
            overlap(&mine, std::slice::from_ref(&theirs)),
            None,
            "B changed, the write changes A"
        );
        let same = changes(&read, &[stops(&[("A", json!(1)), ("B", json!(7))])], &hash);
        assert_eq!(
            overlap(&same, std::slice::from_ref(&theirs)),
            Some(Overlap {
                kind: "stop".into(),
                id: "B".into(),
                seq: 2
            })
        );
    }

    #[test]
    fn a_stale_before_applies_nothing() {
        let mut fold = Checkpoint::empty("stops");
        write(&mut fold, &[stops(&[("A", json!(1))])], None);
        let Composed::Entry(e) =
            compose(&fold, header(2, None), &[stops(&[("A", json!(2))])], &hash)
        else {
            panic!()
        };
        write(&mut fold, &[stops(&[("A", json!(3))])], None);
        let held = fold.clone();
        let refused = apply(&mut fold, &e, &hash).unwrap_err();
        assert!(refused.contains("stop A"), "{refused}");
        assert_eq!(fold, held, "all or none");
    }

    #[test]
    fn one_entry_changes_two_kinds() {
        let mut fold = Checkpoint::empty("stops");
        write(
            &mut fold,
            &[
                stops(&[("B", json!({"events": 1}))]),
                requests(&[("B-1", json!({"status": "ordered"}))]),
            ],
            None,
        );
        let e = write(
            &mut fold,
            &[
                stops(&[("B", json!({"events": 2}))]),
                requests(&[("B-1", json!({"status": "completed"}))]),
            ],
            Some("complete-B-1"),
        )
        .unwrap();
        let kinds: Vec<&str> = e.changes.iter().map(|c| c.kind.as_str()).collect();
        assert_eq!(
            kinds,
            vec!["stop", "stop_request"],
            "one entry, both kinds, in kind order"
        );
        write(&mut fold, &[stops(&[("B", json!({"events": 3}))])], None);
        assert_eq!(
            records_of(&fold, "stop_request")["B-1"],
            json!({"status": "completed"})
        );
    }

    #[test]
    fn a_bad_entry_is_quarantined_and_the_fold_goes_on() {
        let mut live = Checkpoint::empty("stops");
        let e1 = write(&mut live, &[stops(&[("A", json!(1))])], None).unwrap();
        let e3 = write(
            &mut live,
            &[stops(&[("A", json!(1)), ("B", json!(2))])],
            None,
        )
        .unwrap();
        let e3 = Entry { seq: 4, ..e3 };
        let garbage = Stored {
            seq: 2,
            text: "{".into(),
        };
        let other_log = Stored {
            seq: 3,
            text: serde_json::to_string(&Entry {
                log: "plans".into(),
                seq: 3,
                ..e1.clone()
            })
            .unwrap(),
        };
        let folded = fold(
            Checkpoint::empty("stops"),
            &[stored(&e1), garbage, other_log, stored(&e3)],
            &hash,
        )
        .unwrap();
        assert_eq!(
            folded.quarantined.iter().map(|q| q.seq).collect::<Vec<_>>(),
            vec![2, 3]
        );
        assert!(folded.quarantined[1].reason.contains("plans log"));
        assert_eq!(records_of(&folded.fold, "stop").len(), 2, "entry 4 applied");
        assert_eq!(folded.fold.seq, 4);
    }

    #[test]
    fn a_revert_writes_back_and_takes_out_what_the_entry_created() {
        let mut fold = Checkpoint::empty("stops");
        write(&mut fold, &[stops(&[("A", json!(1))])], None);
        let before = fold.clone();
        let e = write(
            &mut fold,
            &[stops(&[("A", json!(2)), ("B", json!(9))])],
            None,
        )
        .unwrap();
        let back = revert(&before, &fold, &e, &hash).unwrap();
        let mut after = fold.clone();
        apply(
            &mut after,
            &Entry::new(header(3, None), back, Some(2)),
            &hash,
        )
        .unwrap();
        assert_eq!(
            records_of(&after, "stop"),
            records_of(&before, "stop"),
            "A back to 1, B out of the fold"
        );

        // A later entry changed A, so a second revert of entry 2 is refused.
        let refused = revert(&before, &after, &e, &hash).unwrap_err();
        assert!(
            refused.contains("stop A") && refused.contains("a person decides"),
            "{refused}"
        );
    }

    /// Property 6, for a kind that writes back its own records.
    #[test]
    fn a_revert_entry_is_the_next_entry_and_refuses_what_the_log_cannot_revert() {
        let mut fold = Checkpoint::empty("stops");
        let e1 = write(&mut fold, &[stops(&[("A", json!(1))])], None).unwrap();
        let before = fold.clone();
        let e2 = write(&mut fold, &[stops(&[("A", json!(2)), ("B", json!(9))])], None).unwrap();
        let entries = [stored(&e1), stored(&e2)];
        let start = || Checkpoint::empty("stops");
        let revert_of = |target, seq, entries: &[Stored]| {
            revert_entry("stops", start(), entries, target, header(seq, None), &[], None, &hash)
        };

        let reverted = revert_of(2, 3, &entries).unwrap();
        assert_eq!(reverted.entry.reverts, Some(2));
        assert_eq!(reverted.entry.changes, revert(&before, &fold, &e2, &hash).unwrap());
        assert_eq!(reverted.states.len(), 2, "A and B, the records entry 2 changed");

        let refused = |r: Result<Reverted, transit_version::Refusal>| r.unwrap_err().to_string();
        assert!(refused(revert_of(2, 2, &entries)).contains("the log's head is 2"));
        assert!(refused(revert_of(2, 3, &entries[1..])).contains("the log has a gap"));
        assert!(refused(revert_of(3, 3, &entries)).contains("not in the entries given"));
        let mut later = Checkpoint::empty("stops");
        later.seq = 2;
        assert!(refused(revert_entry(
            "stops", later, &entries, 2, header(3, None), &[], None, &hash
        ))
        .contains("not after the checkpoint"));
        let unchanged = [Written {
            kind: "stop".into(),
            id: "A".into(),
            version: 1,
            after: Some(json!(2)),
        }, Written {
            kind: "stop".into(),
            id: "B".into(),
            version: 1,
            after: Some(json!(9)),
        }];
        assert!(refused(revert_entry(
            "stops", start(), &entries, 2, header(3, None), &unchanged, None, &hash
        ))
        .contains("changed no record"));
    }

    #[test]
    fn a_kind_writes_back_its_own_records_in_a_revert() {
        let mut fold = Checkpoint::empty("stops");
        write(&mut fold, &[stops(&[("A", json!(1))])], None);
        let before = fold.clone();
        let e = write(
            &mut fold,
            &[stops(&[("A", json!(2)), ("B", json!(9))])],
            None,
        )
        .unwrap();
        let states = revert_states(&before, &fold, &e, &hash).unwrap();
        assert_eq!(states.len(), 2);
        let retired = Written {
            kind: "stop".into(),
            id: "B".into(),
            version: 1,
            after: Some(json!("retired")),
        };
        let back = revert_with(&states, std::slice::from_ref(&retired), &hash).unwrap();
        let mut after = fold.clone();
        apply(
            &mut after,
            &Entry::new(header(3, None), back, Some(2)),
            &hash,
        )
        .unwrap();
        assert_eq!(
            records_of(&after, "stop"),
            BTreeMap::from([("A".into(), json!(1)), ("B".into(), json!("retired"))])
        );
        let stranger = Written {
            kind: "stop".into(),
            id: "C".into(),
            version: 1,
            after: None,
        };
        assert!(revert_with(&states, &[stranger], &hash)
            .unwrap_err()
            .contains("stop C"));
    }

    #[test]
    fn an_entry_reads_back_as_written_and_only_in_its_log() {
        let mut fold = Checkpoint::empty("stops");
        let e = write(&mut fold, &[stops(&[("A", json!(1))])], Some("k")).unwrap();
        assert_eq!(read_entry("stops", &stored(&e)).unwrap(), e);
        assert!(read_entry("plans", &stored(&e)).is_err());
        let newer = stored(&e)
            .text
            .replace("\"schema_version\":1", "\"schema_version\":2");
        assert!(read_entry(
            "stops",
            &Stored {
                seq: 1,
                text: newer
            }
        )
        .is_err());
    }

    /// Property 8, for a field outside the collection that this build does
    /// not know.
    #[test]
    fn a_documents_own_fields_survive_its_records() {
        #[derive(Debug, serde::Deserialize, serde::Serialize, PartialEq)]
        struct Doc {
            kind: String,
            schema_version: u32,
            stops: BTreeMap<String, Value>,
            #[serde(flatten)]
            extra: BTreeMap<String, Value>,
        }
        impl transit_version::Versioned for Doc {
            const KIND: &'static str = "stops";
            const READS: u32 = 1;
            fn schema_version(&self) -> u32 {
                self.schema_version
            }
        }
        let doc = json!({"kind": "stops", "schema_version": 1, "survey_round": 3, "stops": {"A": [1], "B": [2]}});
        let next = document_records(&doc, "stops", "stop", "stops", 1).unwrap();
        let mut fold = Checkpoint::empty("stops");
        write(&mut fold, &next, None);
        let back: Doc = assemble(
            json!({}),
            fold.get("stops", DOCUMENT_ID),
            "stops",
            &fold.records["stop"],
            false,
        )
        .unwrap();
        assert_eq!(serde_json::to_value(back).unwrap(), doc);
        let newer = Held {
            version: 2,
            value: json!({}),
        };
        assert!(assemble::<Doc>(
            json!({}),
            Some(&newer),
            "stops",
            &fold.records["stop"],
            false
        )
        .is_err());
    }
}

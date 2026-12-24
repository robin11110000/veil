//! Veil's rules, written against a plain key-value store so they can be
//! unit-tested natively and run unchanged inside the T3N enclave.
//!
//! Privacy rules this file enforces (each is a deliberate contrast with how
//! mainstream dating apps work):
//! - A like is never revealed unless it is mutual. There is no "who liked me"
//!   call, so a one-sided like cannot leak, not even to the operator's app.
//! - Birth date and who someone is open to dating are only used for matching.
//!   No function returns them to anyone but their owner.
//! - Messages can only be read by the two people in the match.
//! - Deleting an account deletes the profile, likes in both directions,
//!   matches and conversations.
//!
//! Maps (create them before first use, readable and writable only by this
//! contract). Keys use lowercase hex of the user's DID ("id" below).
//! - `profiles`: id -> Profile JSON
//! - `index`:    "all" -> JSON list of ids with a profile
//! - `likes`:    "<from>|<to>" -> Edge JSON (like, pass or block)
//! - `edges`:    "out|<id>" / "in|<id>" -> JSON list of ids, so deletion can
//!               find every edge without scanning
//! - `matches`:  id -> JSON list of MatchEntry
//! - `chats`:    "<pair>|n" -> message count, "<pair>|<i>" -> Message JSON
//! - `reports`:  "<reporter>|<target>" -> Report JSON
//! - `faces`:    id -> FaceRecord (a face fingerprint, never a photo),
//!               "all" -> JSON list of verified ids
//!
//! Face verification: the phone runs a liveness check (turn, blink) and turns
//! the live selfie and each profile photo into face fingerprints. Only the
//! fingerprints come here. The enclave decides: the selfie must match the
//! profile photos, and must not match a face already verified on another
//! account. No function ever returns a fingerprint, to anyone.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fmt;

pub const MAP_TAILS: &[&str] = &["profiles", "index", "likes", "edges", "matches", "chats", "reports", "faces"];

const FEED_LIMIT: usize = 10;
const MESSAGES_PAGE: u64 = 50;
const MAX_PHOTOS: usize = 6;
const MAX_PHOTO_BYTES: usize = 300_000;
const MAX_PROMPTS: usize = 3;
const MAX_MESSAGE_CHARS: usize = 1000;
const MAX_NOTE_CHARS: usize = 200;
const FACE_DIM_MIN: usize = 64;
const FACE_DIM_MAX: usize = 1024;
/// Selfie vs. own profile photo: at least this similar (0..1).
pub const PHOTO_MATCH: f64 = 0.5;
/// Selfie vs. a face verified on another account: this similar means the same person.
pub const DUPLICATE_MATCH: f64 = 0.6;
const MAX_DEMO: usize = 20;
const MAX_HIDDEN_WORDS: usize = 50;
const LIKES_YOU_LIMIT: usize = 50;
const DAY_SECS: u64 = 86_400;

// ---------------------------------------------------------------- storage

pub trait Store {
    fn get(&self, map: &str, key: &[u8]) -> Result<Option<Vec<u8>>, String>;
    fn put(&mut self, map: &str, key: &[u8], value: &[u8]) -> Result<(), String>;
    fn delete(&mut self, map: &str, key: &[u8]) -> Result<bool, String>;
}

/// Who is calling and when, as the host reports it.
pub struct Ctx {
    pub caller: Option<Vec<u8>>,
    pub delegated: bool,
    pub now_secs: u64,
}

// ---------------------------------------------------------------- errors

#[derive(Debug, PartialEq)]
pub enum VeilError {
    NoCaller,
    Delegated,
    BadInput(String),
    NoProfile,
    NotFound,
    NotMatched,
    NotAllowed,
    Storage(String),
}

impl fmt::Display for VeilError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NoCaller => f.write_str("sign in to Veil first"),
            Self::Delegated => f.write_str("only you can do this; an agent acting for you cannot"),
            Self::BadInput(why) => write!(f, "invalid input: {why}"),
            Self::NoProfile => f.write_str("create your profile first"),
            Self::NotFound => f.write_str("that person is not on Veil"),
            Self::NotMatched => f.write_str("you can only do this with a match"),
            Self::NotAllowed => f.write_str("only the Veil operator can do this"),
            Self::Storage(why) => write!(f, "storage error: {why}"),
        }
    }
}

impl From<String> for VeilError {
    fn from(e: String) -> Self {
        Self::Storage(e)
    }
}

type R<T> = Result<T, VeilError>;

// ---------------------------------------------------------------- data

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Gender {
    Woman,
    Man,
    Nonbinary,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Prompt {
    pub question: String,
    pub answer: String,
}

/// Everything a user tells Veil. `birth_date`, `interested_in`, `age_min` and
/// `age_max` are private: only `my_profile` ever returns them.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Profile {
    pub name: String,
    pub birth_date: String,
    pub gender: Gender,
    pub interested_in: Vec<Gender>,
    pub age_min: u8,
    pub age_max: u8,
    pub city: String,
    pub bio: String,
    pub photos: Vec<String>,
    pub prompts: Vec<Prompt>,
    /// Profile details ("vitals"), keyed by `VITAL_KEYS`. All optional.
    #[serde(default)]
    pub vitals: BTreeMap<String, String>,
    /// Which vitals others may see. Everything else stays sealed: used for
    /// matching only, never returned to anyone but the owner.
    #[serde(default)]
    pub show: Vec<String>,
    /// Private filters, checked inside the enclave: for each listed vital,
    /// only people whose answer is in the set appear in your feed. People who
    /// left that vital blank still appear, so nobody is pushed to disclose.
    #[serde(default)]
    pub dealbreakers: BTreeMap<String, Vec<String>>,
}

/// Free-text vitals (max 60 characters) and height in centimetres.
pub const TEXT_VITALS: &[&str] = &["job", "school", "hometown"];
pub const HEIGHT_MIN_CM: u32 = 120;
pub const HEIGHT_MAX_CM: u32 = 230;

/// Vitals with a fixed set of answers. These are the ones that can be dealbreakers.
/// Deliberately absent: ethnicity (no filtering people by race) and any location
/// finer than the city a person types.
pub const CHOICE_VITALS: &[(&str, &[&str])] = &[
    ("intention", &["life_partner", "long_term", "long_term_open", "short_term_open", "short_term", "figuring_out"]),
    ("religion", &["agnostic", "atheist", "buddhist", "christian", "hindu", "jain", "jewish", "muslim", "sikh", "spiritual", "other"]),
    ("politics", &["liberal", "moderate", "conservative", "not_political", "other"]),
    ("drinking", &["yes", "sometimes", "no"]),
    ("smoking", &["yes", "sometimes", "no"]),
    ("kids", &["have", "dont_have"]),
    ("family_plans", &["want", "dont_want", "open", "not_sure"]),
];

fn choice_values(key: &str) -> Option<&'static [&'static str]> {
    CHOICE_VITALS.iter().find(|(k, _)| *k == key).map(|(_, v)| *v)
}

fn is_vital_key(key: &str) -> bool {
    key == "height" || TEXT_VITALS.contains(&key) || choice_values(key).is_some()
}

/// What one person may see of another.
#[derive(Serialize, Debug, PartialEq)]
pub struct PublicView {
    pub id: String,
    pub name: String,
    pub age: u32,
    pub city: String,
    pub bio: String,
    pub photos: Vec<String>,
    pub prompts: Vec<Prompt>,
    /// Only the vitals the owner chose to show.
    pub vitals: BTreeMap<String, String>,
    /// Passed the face check against these exact photos.
    pub verified: bool,
    /// A sample profile added by the operator, labelled as such in the app.
    pub demo: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct FaceRecord {
    pub template: Vec<f32>,
    /// Fingerprint of the profile photos the face was checked against. If the
    /// photos change, the badge lapses until the person verifies again.
    pub photos_fp: String,
    pub at: u64,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum EdgeKind {
    Like,
    Pass,
    Block,
}

/// What a like points at: one photo or one prompt, with an optional note.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct LikeTarget {
    pub kind: String,
    pub index: usize,
    #[serde(default)]
    pub note: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Edge {
    pub kind: EdgeKind,
    #[serde(default)]
    pub target: Option<LikeTarget>,
    pub at: u64,
    /// A rose: one a day, shown first in the other person's Likes You.
    #[serde(default)]
    pub rose: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct MatchEntry {
    pub with: String,
    pub at: u64,
    /// What they liked about you. Only shown once the like is mutual.
    pub their_like: Option<LikeTarget>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Message {
    pub from: String,
    pub text: String,
    pub at: u64,
}

// ---------------------------------------------------------------- helpers

fn caller_id(ctx: &Ctx) -> R<String> {
    let did = ctx.caller.as_deref().ok_or(VeilError::NoCaller)?;
    if ctx.delegated {
        return Err(VeilError::Delegated);
    }
    Ok(hex::encode(did))
}

fn parse<T: for<'de> Deserialize<'de>>(bytes: &[u8]) -> R<T> {
    // serde's message can quote the offending value, so only the position is passed on.
    serde_json::from_slice(bytes)
        .map_err(|e| VeilError::BadInput(format!("unreadable request (line {}, column {})", e.line(), e.column())))
}

fn load<T: for<'de> Deserialize<'de>>(s: &dyn Store, map: &str, key: &str) -> R<Option<T>> {
    match s.get(map, key.as_bytes())? {
        None => Ok(None),
        Some(bytes) => serde_json::from_slice(&bytes)
            .map(Some)
            .map_err(|_| VeilError::Storage(format!("corrupt entry in {map}"))),
    }
}

fn save<T: Serialize>(s: &mut dyn Store, map: &str, key: &str, value: &T) -> R<()> {
    let bytes = serde_json::to_vec(value).map_err(|e| VeilError::Storage(e.to_string()))?;
    Ok(s.put(map, key.as_bytes(), &bytes)?)
}

fn list(s: &dyn Store, map: &str, key: &str) -> R<Vec<String>> {
    Ok(load::<Vec<String>>(s, map, key)?.unwrap_or_default())
}

fn list_add(s: &mut dyn Store, map: &str, key: &str, id: &str) -> R<()> {
    let mut ids = list(s, map, key)?;
    if !ids.iter().any(|x| x == id) {
        ids.push(id.to_string());
        save(s, map, key, &ids)?;
    }
    Ok(())
}

fn list_remove(s: &mut dyn Store, map: &str, key: &str, id: &str) -> R<()> {
    let mut ids = list(s, map, key)?;
    let before = ids.len();
    ids.retain(|x| x != id);
    if ids.is_empty() {
        s.delete(map, key.as_bytes())?;
    } else if ids.len() != before {
        save(s, map, key, &ids)?;
    }
    Ok(())
}

fn edge_key(from: &str, to: &str) -> String {
    format!("{from}|{to}")
}

fn pair_key(a: &str, b: &str) -> String {
    if a < b {
        format!("{a}:{b}")
    } else {
        format!("{b}:{a}")
    }
}

fn require_id(v: &Value, field: &str) -> R<String> {
    let id = v
        .get(field)
        .and_then(Value::as_str)
        .ok_or_else(|| VeilError::BadInput(format!("missing {field}")))?;
    if id.is_empty() || id.len() > 512 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(VeilError::BadInput(format!("{field} is not a Veil id")));
    }
    Ok(id.to_ascii_lowercase())
}

// ---------------------------------------------------------------- dates

/// Days since 1970-01-01 for a proleptic Gregorian date (Howard Hinnant's algorithm).
fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = (m as i64 + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d as i64 - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    (y, m, d)
}

fn parse_date(s: &str) -> Option<(i64, u32, u32)> {
    let mut parts = s.split('-');
    let y: i64 = parts.next()?.parse().ok()?;
    let m: u32 = parts.next()?.parse().ok()?;
    let d: u32 = parts.next()?.parse().ok()?;
    if parts.next().is_some() || s.len() != 10 || !(1..=12).contains(&m) || d == 0 {
        return None;
    }
    // Reject impossible days such as 2023-02-30 by round-tripping.
    (civil_from_days(days_from_civil(y, m, d)) == (y, m, d)).then_some((y, m, d))
}

/// Whole years between `birth_date` and `now_secs`, or None if the date is invalid or in the future.
pub fn age_on(birth_date: &str, now_secs: u64) -> Option<u32> {
    let (by, bm, bd) = parse_date(birth_date)?;
    let (ny, nm, nd) = civil_from_days((now_secs / 86_400) as i64);
    if (by, bm, bd) > (ny, nm, nd) {
        return None;
    }
    let mut age = ny - by;
    if (nm, nd) < (bm, bd) {
        age -= 1;
    }
    u32::try_from(age).ok()
}

// ---------------------------------------------------------------- validation

fn check_text(field: &str, value: &str, min: usize, max: usize) -> R<()> {
    let n = value.trim().chars().count();
    if n < min || n > max {
        return Err(VeilError::BadInput(format!("{field} must be {min}-{max} characters")));
    }
    Ok(())
}

pub fn validate_profile(p: &Profile, now_secs: u64) -> R<()> {
    check_text("name", &p.name, 1, 40)?;
    check_text("city", &p.city, 1, 60)?;
    check_text("bio", &p.bio, 0, 500)?;
    let age = age_on(&p.birth_date, now_secs).ok_or_else(|| VeilError::BadInput("birth_date must be a real past date, YYYY-MM-DD".into()))?;
    if age < 18 {
        return Err(VeilError::BadInput("you must be 18 or older to use Veil".into()));
    }
    if age > 100 {
        return Err(VeilError::BadInput("check your birth date".into()));
    }
    if p.interested_in.is_empty() {
        return Err(VeilError::BadInput("choose who you are open to meeting".into()));
    }
    if p.age_min < 18 || p.age_min > p.age_max || p.age_max > 100 {
        return Err(VeilError::BadInput("age range must be between 18 and 100".into()));
    }
    if p.photos.is_empty() || p.photos.len() > MAX_PHOTOS {
        return Err(VeilError::BadInput(format!("add 1-{MAX_PHOTOS} photos")));
    }
    for photo in &p.photos {
        let ok_type = ["data:image/jpeg;base64,", "data:image/webp;base64,", "data:image/png;base64,"]
            .iter()
            .any(|prefix| photo.starts_with(prefix));
        if !ok_type || photo.len() > MAX_PHOTO_BYTES {
            return Err(VeilError::BadInput("each photo must be a JPEG, WebP or PNG under 300 KB".into()));
        }
    }
    if p.prompts.len() > MAX_PROMPTS {
        return Err(VeilError::BadInput(format!("up to {MAX_PROMPTS} prompts")));
    }
    for prompt in &p.prompts {
        check_text("prompt question", &prompt.question, 1, 120)?;
        check_text("prompt answer", &prompt.answer, 1, 300)?;
    }
    for (key, value) in &p.vitals {
        if key == "height" {
            let cm: u32 = value.parse().map_err(|_| VeilError::BadInput("height must be a whole number of cm".into()))?;
            if !(HEIGHT_MIN_CM..=HEIGHT_MAX_CM).contains(&cm) {
                return Err(VeilError::BadInput(format!("height must be {HEIGHT_MIN_CM}-{HEIGHT_MAX_CM} cm")));
            }
        } else if TEXT_VITALS.contains(&key.as_str()) {
            check_text(key, value, 1, 60)?;
        } else if let Some(allowed) = choice_values(key) {
            if !allowed.contains(&value.as_str()) {
                return Err(VeilError::BadInput(format!("{value} is not an option for {key}")));
            }
        } else {
            return Err(VeilError::BadInput(format!("unknown profile detail {key}")));
        }
    }
    for key in &p.show {
        if !is_vital_key(key) {
            return Err(VeilError::BadInput(format!("unknown profile detail {key}")));
        }
    }
    for (key, values) in &p.dealbreakers {
        let allowed = choice_values(key).ok_or_else(|| VeilError::BadInput(format!("{key} cannot be a dealbreaker")))?;
        if values.is_empty() || values.iter().any(|v| !allowed.contains(&v.as_str())) {
            return Err(VeilError::BadInput(format!("dealbreaker for {key} must list valid options")));
        }
    }
    Ok(())
}

fn public_view(s: &dyn Store, id: &str, p: &Profile, now_secs: u64) -> R<PublicView> {
    Ok(PublicView {
        id: id.to_string(),
        name: p.name.clone(),
        age: age_on(&p.birth_date, now_secs).unwrap_or(0),
        city: p.city.clone(),
        bio: p.bio.clone(),
        photos: p.photos.clone(),
        prompts: p.prompts.clone(),
        vitals: p
            .vitals
            .iter()
            .filter(|(k, _)| p.show.iter().any(|s| s == *k))
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect(),
        verified: is_verified(s, id, p)?,
        demo: is_demo(s, id)?,
    })
}

// ---------------------------------------------------------------- faces

/// FNV-1a over the photos, so a changed photo set is noticed without storing it twice.
fn photos_fingerprint(photos: &[String]) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for photo in photos {
        for b in photo.bytes().chain(std::iter::once(0u8)) {
            h ^= b as u64;
            h = h.wrapping_mul(0x0000_0100_0000_01b3);
        }
    }
    format!("{h:016x}")
}

/// Face similarity in 0..1, the same formula the phone's face library uses
/// (Euclidean distance, multiplier 25, normalised to the 0.2..0.8 band), so
/// thresholds mean the same thing on both sides.
pub fn face_similarity(a: &[f32], b: &[f32]) -> f64 {
    if a.len() != b.len() || a.is_empty() {
        return 0.0;
    }
    let sum: f64 = a.iter().zip(b).map(|(x, y)| ((*x - *y) as f64).powi(2)).sum();
    let dist = (100.0 * 25.0 * sum).round() / 100.0;
    if dist == 0.0 {
        return 1.0;
    }
    let norm = (1.0 - dist.sqrt() / 100.0 - 0.2) / (0.8 - 0.2);
    (norm.clamp(0.0, 1.0) * 100.0).round() / 100.0
}

fn check_template(t: &[f32], what: &str) -> R<()> {
    if t.len() < FACE_DIM_MIN || t.len() > FACE_DIM_MAX || t.iter().any(|x| !x.is_finite() || x.abs() > 10.0) {
        return Err(VeilError::BadInput(format!("{what} is not a face fingerprint")));
    }
    Ok(())
}

fn is_verified(s: &dyn Store, id: &str, p: &Profile) -> R<bool> {
    Ok(matches!(load::<FaceRecord>(s, "faces", id)?, Some(f) if f.photos_fp == photos_fingerprint(&p.photos)))
}

fn is_demo(s: &dyn Store, id: &str) -> R<bool> {
    Ok(list(s, "index", "demo")?.iter().any(|x| x == id))
}

/// `a`'s private dealbreakers allow `b`. Blank answers pass.
fn passes_dealbreakers(a: &Profile, b: &Profile) -> bool {
    a.dealbreakers.iter().all(|(key, allowed)| match b.vitals.get(key) {
        Some(answer) => allowed.iter().any(|v| v == answer),
        None => true,
    })
}

/// Both people are open to each other's gender and age, and pass each
/// other's private dealbreakers.
fn compatible(a: &Profile, b: &Profile, now_secs: u64) -> bool {
    let (Some(age_a), Some(age_b)) = (age_on(&a.birth_date, now_secs), age_on(&b.birth_date, now_secs)) else {
        return false;
    };
    let a_ok_with_b = a.interested_in.contains(&b.gender) && (a.age_min as u32..=a.age_max as u32).contains(&age_b);
    let b_ok_with_a = b.interested_in.contains(&a.gender) && (b.age_min as u32..=b.age_max as u32).contains(&age_a);
    a_ok_with_b && b_ok_with_a && passes_dealbreakers(a, b) && passes_dealbreakers(b, a)
}

fn blocked_either_way(s: &dyn Store, a: &str, b: &str) -> R<bool> {
    for key in [edge_key(a, b), edge_key(b, a)] {
        if let Some(edge) = load::<Edge>(s, "likes", &key)? {
            if edge.kind == EdgeKind::Block {
                return Ok(true);
            }
        }
    }
    Ok(false)
}

fn set_edge(s: &mut dyn Store, from: &str, to: &str, edge: &Edge) -> R<()> {
    save(s, "likes", &edge_key(from, to), edge)?;
    list_add(s, "edges", &format!("out|{from}"), to)?;
    list_add(s, "edges", &format!("in|{to}"), from)
}

fn remove_match_entry(s: &mut dyn Store, owner: &str, with: &str) -> R<bool> {
    let mut entries = load::<Vec<MatchEntry>>(s, "matches", owner)?.unwrap_or_default();
    let before = entries.len();
    entries.retain(|e| e.with != with);
    let removed = entries.len() != before;
    if entries.is_empty() {
        s.delete("matches", owner.as_bytes())?;
    } else if removed {
        save(s, "matches", owner, &entries)?;
    }
    Ok(removed)
}

fn delete_chat(s: &mut dyn Store, a: &str, b: &str) -> R<()> {
    let pair = pair_key(a, b);
    let count = load::<u64>(s, "chats", &format!("{pair}|n"))?.unwrap_or(0);
    for i in 0..count {
        s.delete("chats", format!("{pair}|{i}").as_bytes())?;
    }
    s.delete("chats", format!("{pair}|n").as_bytes())?;
    Ok(())
}

fn is_matched(s: &dyn Store, me: &str, other: &str) -> R<bool> {
    Ok(load::<Vec<MatchEntry>>(s, "matches", me)?
        .unwrap_or_default()
        .iter()
        .any(|e| e.with == other))
}

// ---------------------------------------------------------------- functions

pub fn save_profile(s: &mut dyn Store, ctx: &Ctx, input: &[u8]) -> R<Value> {
    let me = caller_id(ctx)?;
    let profile: Profile = parse(input)?;
    validate_profile(&profile, ctx.now_secs)?;
    let created = load::<Profile>(s, "profiles", &me)?.is_none();
    save(s, "profiles", &me, &profile)?;
    list_add(s, "index", "all", &me)?;
    Ok(json!({ "saved": true, "id": me, "custom": { "veil_op": "save_profile", "created": created.to_string() } }))
}

pub fn my_profile(s: &dyn Store, ctx: &Ctx) -> R<Value> {
    let me = caller_id(ctx)?;
    let profile = load::<Profile>(s, "profiles", &me)?.ok_or(VeilError::NoProfile)?;
    let verified = is_verified(s, &me, &profile)?;
    Ok(json!({ "id": me, "profile": profile, "verified": verified, "custom": { "veil_op": "my_profile" } }))
}

pub fn feed(s: &dyn Store, ctx: &Ctx) -> R<Value> {
    let me = caller_id(ctx)?;
    let mine = load::<Profile>(s, "profiles", &me)?.ok_or(VeilError::NoProfile)?;
    let demo = list(s, "index", "demo")?;
    let all = list(s, "index", "all")?;
    // Real people first, then labelled demo profiles.
    let ordered = all.iter().filter(|id| !demo.contains(id)).chain(all.iter().filter(|id| demo.contains(id)));
    let mut people = Vec::new();
    for id in ordered {
        if people.len() >= FEED_LIMIT {
            break;
        }
        if *id == me || load::<Edge>(s, "likes", &edge_key(&me, id))?.is_some() || blocked_either_way(s, &me, id)? {
            continue;
        }
        if is_paused(s, id)? {
            continue;
        }
        let Some(theirs) = load::<Profile>(s, "profiles", id)? else { continue };
        if compatible(&mine, &theirs, ctx.now_secs) {
            people.push(public_view(s, id, &theirs, ctx.now_secs)?);
        }
    }
    let n = people.len();
    Ok(json!({ "people": people, "custom": { "veil_op": "feed", "shown": n.to_string() } }))
}

pub fn like(s: &mut dyn Store, ctx: &Ctx, input: &[u8]) -> R<Value> {
    let me = caller_id(ctx)?;
    let v: Value = parse(input)?;
    let to = require_id(&v, "to")?;
    if to == me {
        return Err(VeilError::BadInput("you cannot like yourself".into()));
    }
    load::<Profile>(s, "profiles", &me)?.ok_or(VeilError::NoProfile)?;
    let theirs = load::<Profile>(s, "profiles", &to)?.ok_or(VeilError::NotFound)?;
    let they_liked_me = matches!(load::<Edge>(s, "likes", &edge_key(&to, &me))?, Some(e) if e.kind == EdgeKind::Like);
    // Liking someone back from Likes You needs no photo or prompt, like Hinge.
    let target: Option<LikeTarget> = match v.get("target") {
        None | Some(Value::Null) if they_liked_me => None,
        t => Some(
            serde_json::from_value(t.cloned().unwrap_or(Value::Null))
                .map_err(|_| VeilError::BadInput("target must be { kind: \"photo\"|\"prompt\", index, note }".into()))?,
        ),
    };
    if let Some(target) = &target {
        let max_index = match target.kind.as_str() {
            "photo" => theirs.photos.len(),
            "prompt" => theirs.prompts.len(),
            _ => return Err(VeilError::BadInput("target kind must be photo or prompt".into())),
        };
        if target.index >= max_index {
            return Err(VeilError::BadInput("that photo or prompt does not exist".into()));
        }
        check_text("note", &target.note, 0, MAX_NOTE_CHARS)?;
    }
    let rose = v.get("rose").and_then(Value::as_bool).unwrap_or(false);
    if rose {
        let today = ctx.now_secs / DAY_SECS;
        if load::<u64>(s, "index", &format!("rose|{me}"))? == Some(today) {
            return Err(VeilError::BadInput("you've sent today's rose. You get a new one tomorrow".into()));
        }
        save(s, "index", &format!("rose|{me}"), &today)?;
    }
    if blocked_either_way(s, &me, &to)? {
        // Same answer as an unanswered like, so a block is never revealed.
        return Ok(json!({ "matched": false, "custom": { "veil_op": "like", "matched": "false" } }));
    }
    s.delete("index", format!("lastpass|{me}").as_bytes())?;
    set_edge(s, &me, &to, &Edge { kind: EdgeKind::Like, target: target.clone(), at: ctx.now_secs, rose })?;
    // Demo profiles like everyone back, so the match and chat flow can be tried.
    if is_demo(s, &to)? && load::<Edge>(s, "likes", &edge_key(&to, &me))?.is_none() {
        set_edge(s, &to, &me, &Edge { kind: EdgeKind::Like, target: None, at: ctx.now_secs, rose: false })?;
    }

    let theirs_to_me = load::<Edge>(s, "likes", &edge_key(&to, &me))?;
    let mutual = matches!(&theirs_to_me, Some(e) if e.kind == EdgeKind::Like);
    if !mutual {
        return Ok(json!({ "matched": false, "custom": { "veil_op": "like", "matched": "false" } }));
    }
    if !is_matched(s, &me, &to)? {
        let their_target = theirs_to_me.and_then(|e| e.target);
        let mut mine = load::<Vec<MatchEntry>>(s, "matches", &me)?.unwrap_or_default();
        mine.push(MatchEntry { with: to.clone(), at: ctx.now_secs, their_like: their_target });
        save(s, "matches", &me, &mine)?;
        let mut other = load::<Vec<MatchEntry>>(s, "matches", &to)?.unwrap_or_default();
        other.push(MatchEntry { with: me.clone(), at: ctx.now_secs, their_like: target });
        save(s, "matches", &to, &other)?;
    }
    Ok(json!({
        "matched": true,
        "match": public_view(s, &to, &theirs, ctx.now_secs)?,
        "custom": { "veil_op": "like", "matched": "true" },
    }))
}

pub fn pass(s: &mut dyn Store, ctx: &Ctx, input: &[u8]) -> R<Value> {
    let me = caller_id(ctx)?;
    let to = require_id(&parse::<Value>(input)?, "to")?;
    if to == me {
        return Err(VeilError::BadInput("you cannot pass on yourself".into()));
    }
    // A pass never overwrites a block.
    if !blocked_either_way(s, &me, &to)? {
        set_edge(s, &me, &to, &Edge { kind: EdgeKind::Pass, target: None, at: ctx.now_secs, rose: false })?;
        save(s, "index", &format!("lastpass|{me}"), &to)?;
    }
    Ok(json!({ "passed": true, "custom": { "veil_op": "pass" } }))
}

pub fn matches(s: &dyn Store, ctx: &Ctx) -> R<Value> {
    let me = caller_id(ctx)?;
    let mut out = Vec::new();
    for entry in load::<Vec<MatchEntry>>(s, "matches", &me)?.unwrap_or_default() {
        let Some(profile) = load::<Profile>(s, "profiles", &entry.with)? else { continue };
        let pair = pair_key(&me, &entry.with);
        let count = load::<u64>(s, "chats", &format!("{pair}|n"))?.unwrap_or(0);
        let last = if count > 0 { load::<Message>(s, "chats", &format!("{pair}|{}", count - 1))? } else { None };
        out.push(json!({
            "person": public_view(s, &entry.with, &profile, ctx.now_secs)?,
            "matched_at": entry.at,
            "their_like": entry.their_like,
            "last_message": last,
        }));
    }
    let n = out.len();
    Ok(json!({ "matches": out, "custom": { "veil_op": "matches", "count": n.to_string() } }))
}

pub fn send_message(s: &mut dyn Store, ctx: &Ctx, input: &[u8]) -> R<Value> {
    let me = caller_id(ctx)?;
    let v: Value = parse(input)?;
    let to = require_id(&v, "to")?;
    let text = v.get("text").and_then(Value::as_str).unwrap_or("").trim().to_string();
    check_text("message", &text, 1, MAX_MESSAGE_CHARS)?;
    if !is_matched(s, &me, &to)? {
        return Err(VeilError::NotMatched);
    }
    let pair = pair_key(&me, &to);
    let count_key = format!("{pair}|n");
    let count = load::<u64>(s, "chats", &count_key)?.unwrap_or(0);
    save(s, "chats", &format!("{pair}|{count}"), &Message { from: me, text, at: ctx.now_secs })?;
    save(s, "chats", &count_key, &(count + 1))?;
    Ok(json!({ "sent": true, "index": count, "custom": { "veil_op": "send_message" } }))
}

pub fn messages(s: &dyn Store, ctx: &Ctx, input: &[u8]) -> R<Value> {
    let me = caller_id(ctx)?;
    let v: Value = parse(input)?;
    let with = require_id(&v, "with")?;
    if !is_matched(s, &me, &with)? {
        return Err(VeilError::NotMatched);
    }
    let pair = pair_key(&me, &with);
    let count = load::<u64>(s, "chats", &format!("{pair}|n"))?.unwrap_or(0);
    let after = v.get("after").and_then(Value::as_u64);
    let start = match after {
        Some(a) => (a + 1).min(count),
        None => count.saturating_sub(MESSAGES_PAGE),
    };
    let end = (start + MESSAGES_PAGE).min(count);
    let mut out = Vec::new();
    for i in start..end {
        if let Some(m) = load::<Message>(s, "chats", &format!("{pair}|{i}"))? {
            out.push(json!({ "index": i, "mine": m.from == me, "text": m.text, "at": m.at }));
        }
    }
    Ok(json!({ "messages": out, "total": count, "custom": { "veil_op": "messages" } }))
}

fn block(s: &mut dyn Store, me: &str, other: &str, now: u64) -> R<()> {
    set_edge(s, me, other, &Edge { kind: EdgeKind::Block, target: None, at: now, rose: false })?;
    let was_matched = remove_match_entry(s, me, other)?;
    remove_match_entry(s, other, me)?;
    if was_matched {
        delete_chat(s, me, other)?;
    }
    Ok(())
}

pub fn unmatch(s: &mut dyn Store, ctx: &Ctx, input: &[u8]) -> R<Value> {
    let me = caller_id(ctx)?;
    let with = require_id(&parse::<Value>(input)?, "with")?;
    if !is_matched(s, &me, &with)? {
        return Err(VeilError::NotMatched);
    }
    block(s, &me, &with, ctx.now_secs)?;
    Ok(json!({ "unmatched": true, "custom": { "veil_op": "unmatch" } }))
}

pub fn report(s: &mut dyn Store, ctx: &Ctx, input: &[u8]) -> R<Value> {
    let me = caller_id(ctx)?;
    let v: Value = parse(input)?;
    let target = require_id(&v, "target")?;
    let reason = v.get("reason").and_then(Value::as_str).unwrap_or("").trim().to_string();
    check_text("reason", &reason, 1, 500)?;
    if target == me {
        return Err(VeilError::BadInput("you cannot report yourself".into()));
    }
    load::<Profile>(s, "profiles", &target)?.ok_or(VeilError::NotFound)?;
    save(s, "reports", &edge_key(&me, &target), &json!({ "reason": reason, "at": ctx.now_secs }))?;
    block(s, &me, &target, ctx.now_secs)?;
    Ok(json!({ "reported": true, "custom": { "veil_op": "report" } }))
}

/// Public, aggregate-only numbers for the traction dashboard: how many
/// profiles exist. No ids, names or anything else about anyone.
pub fn stats(s: &dyn Store) -> R<Value> {
    let demo = list(s, "index", "demo")?.len();
    let profiles = list(s, "index", "all")?.len().saturating_sub(demo);
    let verified = list(s, "faces", "all")?.len();
    Ok(json!({ "profiles": profiles, "verified": verified, "demo": demo, "custom": { "veil_op": "stats" } }))
}

pub fn delete_account(s: &mut dyn Store, ctx: &Ctx) -> R<Value> {
    let me = caller_id(ctx)?;
    erase(s, &me)?;
    // Reports this user filed stay, so moderation still works after they leave.
    Ok(json!({ "deleted": true, "custom": { "veil_op": "delete_account" } }))
}

/// Remove everything about one id: profile, likes both ways, matches, chats, face.
fn erase(s: &mut dyn Store, me: &str) -> R<()> {
    let me = me.to_string();
    for entry in load::<Vec<MatchEntry>>(s, "matches", &me)?.unwrap_or_default() {
        remove_match_entry(s, &entry.with, &me)?;
        delete_chat(s, &me, &entry.with)?;
    }
    s.delete("matches", me.as_bytes())?;
    for to in list(s, "edges", &format!("out|{me}"))? {
        s.delete("likes", edge_key(&me, &to).as_bytes())?;
        list_remove(s, "edges", &format!("in|{to}"), &me)?;
    }
    for from in list(s, "edges", &format!("in|{me}"))? {
        if load::<String>(s, "index", &format!("lastpass|{from}"))?.as_deref() == Some(me.as_str()) {
            s.delete("index", format!("lastpass|{from}").as_bytes())?;
        }
        s.delete("likes", edge_key(&from, &me).as_bytes())?;
        list_remove(s, "edges", &format!("out|{from}"), &me)?;
    }
    s.delete("edges", format!("out|{me}").as_bytes())?;
    s.delete("edges", format!("in|{me}").as_bytes())?;
    s.delete("profiles", me.as_bytes())?;
    list_remove(s, "index", "all", &me)?;
    s.delete("faces", me.as_bytes())?;
    list_remove(s, "faces", "all", &me)?;
    for k in ["rose", "paused", "hw", "lastpass"] {
        s.delete("index", format!("{k}|{me}").as_bytes())?;
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct FaceInput {
    selfie: Vec<f32>,
    /// One fingerprint per profile photo, in order; empty where no face was found.
    photos: Vec<Vec<f32>>,
    /// The phone's liveness check (head turn, blink, anti-spoofing) passed.
    live: bool,
}

pub fn verify_face(s: &mut dyn Store, ctx: &Ctx, input: &[u8]) -> R<Value> {
    let me = caller_id(ctx)?;
    let f: FaceInput = parse(input)?;
    let profile = load::<Profile>(s, "profiles", &me)?.ok_or(VeilError::NoProfile)?;
    if !f.live {
        return Err(VeilError::BadInput("the liveness check did not pass; try again in good light".into()));
    }
    check_template(&f.selfie, "selfie")?;
    if f.photos.len() != profile.photos.len() {
        return Err(VeilError::BadInput("send one fingerprint per profile photo".into()));
    }
    let mut best: f64 = 0.0;
    for t in f.photos.iter().filter(|t| !t.is_empty()) {
        check_template(t, "photo")?;
        best = best.max(face_similarity(&f.selfie, t));
    }
    if best < PHOTO_MATCH {
        return Err(VeilError::BadInput("your selfie doesn't match your profile photos. Add a clear photo of your face and try again".into()));
    }
    for other in list(s, "faces", "all")? {
        if other == me {
            continue;
        }
        if let Some(rec) = load::<FaceRecord>(s, "faces", &other)? {
            if face_similarity(&f.selfie, &rec.template) >= DUPLICATE_MATCH {
                // Never says which account, so this cannot be used to look people up.
                return Err(VeilError::BadInput("this face is already verified on another Veil account".into()));
            }
        }
    }
    let rec = FaceRecord { template: f.selfie, photos_fp: photos_fingerprint(&profile.photos), at: ctx.now_secs };
    save(s, "faces", &me, &rec)?;
    list_add(s, "faces", "all", &me)?;
    Ok(json!({ "verified": true, "custom": { "veil_op": "verify_face" } }))
}

fn demo_id(i: usize) -> String {
    format!("de{:038x}", i + 1)
}

/// Operator only: replace the labelled demo profiles.
pub fn seed_demo(s: &mut dyn Store, ctx: &Ctx, tenant: &[u8], input: &[u8]) -> R<Value> {
    if ctx.delegated || ctx.caller.as_deref() != Some(tenant) {
        return Err(VeilError::NotAllowed);
    }
    #[derive(Deserialize)]
    struct Seed {
        profiles: Vec<Profile>,
    }
    let seed: Seed = parse(input)?;
    if seed.profiles.len() > MAX_DEMO {
        return Err(VeilError::BadInput(format!("up to {MAX_DEMO} demo profiles")));
    }
    for p in &seed.profiles {
        validate_profile(p, ctx.now_secs)?;
    }
    for id in list(s, "index", "demo")? {
        erase(s, &id)?;
    }
    s.delete("index", b"demo")?;
    for (i, p) in seed.profiles.iter().enumerate() {
        let id = demo_id(i);
        save(s, "profiles", &id, p)?;
        list_add(s, "index", "all", &id)?;
        list_add(s, "index", "demo", &id)?;
    }
    let n = seed.profiles.len();
    Ok(json!({ "seeded": n, "custom": { "veil_op": "seed_demo" } }))
}

// ---------------------------------------------------------------- likes you, rewind, settings

fn is_paused(s: &dyn Store, id: &str) -> R<bool> {
    Ok(load::<bool>(s, "index", &format!("paused|{id}"))?.unwrap_or(false))
}

fn hidden_words(s: &dyn Store, id: &str) -> R<Vec<String>> {
    Ok(load::<Vec<String>>(s, "index", &format!("hw|{id}"))?.unwrap_or_default())
}

/// People who liked the caller and are waiting for an answer, with what they
/// liked and their note. Only the person who was liked ever sees this. Roses
/// come first, then the newest. Likes whose note contains one of the caller's
/// hidden words go to a separate list, like Hinge's Hidden Words.
pub fn likes_you(s: &dyn Store, ctx: &Ctx) -> R<Value> {
    let me = caller_id(ctx)?;
    load::<Profile>(s, "profiles", &me)?.ok_or(VeilError::NoProfile)?;
    let words: Vec<String> = hidden_words(s, &me)?.iter().map(|w| w.to_lowercase()).collect();
    let mut found = Vec::new();
    for from in list(s, "edges", &format!("in|{me}"))? {
        let Some(edge) = load::<Edge>(s, "likes", &edge_key(&from, &me))? else { continue };
        if edge.kind != EdgeKind::Like
            || load::<Edge>(s, "likes", &edge_key(&me, &from))?.is_some()
            || blocked_either_way(s, &me, &from)?
            || is_demo(s, &from)?
        {
            continue;
        }
        let Some(profile) = load::<Profile>(s, "profiles", &from)? else { continue };
        let note = edge.target.as_ref().map(|t| t.note.to_lowercase()).unwrap_or_default();
        let hidden = !note.is_empty() && words.iter().any(|w| note.contains(w.as_str()));
        found.push((edge.rose, edge.at, hidden, json!({
            "person": public_view(s, &from, &profile, ctx.now_secs)?,
            "liked": edge.target,
            "rose": edge.rose,
            "at": edge.at,
        })));
    }
    found.sort_by(|a, b| b.0.cmp(&a.0).then(b.1.cmp(&a.1)));
    found.truncate(LIKES_YOU_LIMIT);
    let (hidden, shown): (Vec<_>, Vec<_>) = found.into_iter().partition(|f| f.2);
    let likes: Vec<Value> = shown.into_iter().map(|f| f.3).collect();
    let hidden: Vec<Value> = hidden.into_iter().map(|f| f.3).collect();
    let n = likes.len();
    Ok(json!({ "likes": likes, "hidden": hidden, "custom": { "veil_op": "likes_you", "count": n.to_string() } }))
}

/// Undo the caller's most recent pass, so that person can show up again.
pub fn rewind(s: &mut dyn Store, ctx: &Ctx) -> R<Value> {
    let me = caller_id(ctx)?;
    let key = format!("lastpass|{me}");
    let Some(to) = load::<String>(s, "index", &key)? else {
        return Err(VeilError::BadInput("there's nothing to undo".into()));
    };
    s.delete("index", key.as_bytes())?;
    if matches!(load::<Edge>(s, "likes", &edge_key(&me, &to))?, Some(e) if e.kind == EdgeKind::Pass) {
        s.delete("likes", edge_key(&me, &to).as_bytes())?;
        list_remove(s, "edges", &format!("out|{me}"), &to)?;
        list_remove(s, "edges", &format!("in|{to}"), &me)?;
    }
    let person = match load::<Profile>(s, "profiles", &to)? {
        Some(p) if !blocked_either_way(s, &me, &to)? => Some(public_view(s, &to, &p, ctx.now_secs)?),
        _ => None,
    };
    Ok(json!({ "person": person, "custom": { "veil_op": "rewind" } }))
}

/// The caller's own settings: pause, hidden words and whether today's rose is left.
pub fn my_settings(s: &dyn Store, ctx: &Ctx) -> R<Value> {
    let me = caller_id(ctx)?;
    let rose_left = load::<u64>(s, "index", &format!("rose|{me}"))? != Some(ctx.now_secs / DAY_SECS);
    Ok(json!({
        "paused": is_paused(s, &me)?,
        "hidden_words": hidden_words(s, &me)?,
        "rose_available": rose_left,
        "custom": { "veil_op": "my_settings" },
    }))
}

/// Change pause and/or hidden words. Paused people leave everyone's Discover
/// but keep their matches and chats.
pub fn save_settings(s: &mut dyn Store, ctx: &Ctx, input: &[u8]) -> R<Value> {
    let me = caller_id(ctx)?;
    load::<Profile>(s, "profiles", &me)?.ok_or(VeilError::NoProfile)?;
    let v: Value = parse(input)?;
    if let Some(p) = v.get("paused") {
        let p = p.as_bool().ok_or_else(|| VeilError::BadInput("paused must be true or false".into()))?;
        save(s, "index", &format!("paused|{me}"), &p)?;
    }
    if let Some(w) = v.get("hidden_words") {
        let words: Vec<String> = serde_json::from_value(w.clone())
            .map_err(|_| VeilError::BadInput("hidden_words must be a list of words".into()))?;
        let mut clean: Vec<String> = Vec::new();
        for w in words {
            let w = w.trim().to_lowercase();
            check_text("hidden word", &w, 1, 30)?;
            if !clean.contains(&w) {
                clean.push(w);
            }
        }
        if clean.len() > MAX_HIDDEN_WORDS {
            return Err(VeilError::BadInput(format!("at most {MAX_HIDDEN_WORDS} hidden words")));
        }
        save(s, "index", &format!("hw|{me}"), &clean)?;
    }
    Ok(json!({ "saved": true, "custom": { "veil_op": "save_settings" } }))
}

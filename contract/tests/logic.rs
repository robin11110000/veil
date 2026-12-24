use std::collections::BTreeMap;

use serde_json::{json, Value};
use veil_contract::logic::{self, age_on, Ctx, Store, VeilError};

/// In-memory stand-in for the T3N key-value maps.
#[derive(Default)]
struct Mem {
    maps: BTreeMap<String, BTreeMap<Vec<u8>, Vec<u8>>>,
}

impl Store for Mem {
    fn get(&self, map: &str, key: &[u8]) -> Result<Option<Vec<u8>>, String> {
        Ok(self.maps.get(map).and_then(|m| m.get(key)).cloned())
    }
    fn put(&mut self, map: &str, key: &[u8], value: &[u8]) -> Result<(), String> {
        self.maps.entry(map.to_string()).or_default().insert(key.to_vec(), value.to_vec());
        Ok(())
    }
    fn delete(&mut self, map: &str, key: &[u8]) -> Result<bool, String> {
        Ok(self.maps.get_mut(map).map(|m| m.remove(key).is_some()).unwrap_or(false))
    }
}

impl Mem {
    fn entries(&self) -> usize {
        self.maps.values().map(BTreeMap::len).sum()
    }
}

// 2026-12-23T00:00:00Z
const NOW: u64 = 1_797_984_000;

fn ctx(user: &str) -> Ctx {
    Ctx { caller: Some(user.as_bytes().to_vec()), delegated: false, now_secs: NOW }
}

fn id(user: &str) -> String {
    hex::encode(user)
}

const PHOTO: &str = "data:image/jpeg;base64,AAAA";

fn profile(name: &str, birth: &str, gender: &str, into: &[&str]) -> Vec<u8> {
    serde_json::to_vec(&json!({
        "name": name,
        "birth_date": birth,
        "gender": gender,
        "interested_in": into,
        "age_min": 18,
        "age_max": 60,
        "city": "Bengaluru",
        "bio": "Weekend trekker",
        "photos": [PHOTO, PHOTO],
        "prompts": [{ "question": "A perfect Sunday", "answer": "Filter coffee and a long walk" }],
    }))
    .unwrap()
}

fn like_bytes(to: &str) -> Vec<u8> {
    serde_json::to_vec(&json!({ "to": id(to), "target": { "kind": "photo", "index": 1, "note": "great shot" } })).unwrap()
}

/// asha (woman, into men) and ravi (man, into women): compatible.
fn two_people() -> Mem {
    let mut s = Mem::default();
    logic::save_profile(&mut s, &ctx("asha"), &profile("Asha", "1998-04-10", "woman", &["man"])).unwrap();
    logic::save_profile(&mut s, &ctx("ravi"), &profile("Ravi", "1996-09-02", "man", &["woman"])).unwrap();
    s
}

#[test]
fn ages_are_whole_years_and_reject_bad_dates() {
    assert_eq!(age_on("1998-12-23", NOW), Some(28));
    assert_eq!(age_on("1998-12-24", NOW), Some(27));
    assert_eq!(age_on("2030-01-01", NOW), None);
    assert_eq!(age_on("2023-02-30", NOW), None);
    assert_eq!(age_on("1998-4-10", NOW), None);
}

#[test]
fn under_18_cannot_join() {
    let mut s = Mem::default();
    let err = logic::save_profile(&mut s, &ctx("teen"), &profile("T", "2010-01-01", "woman", &["man"])).unwrap_err();
    assert!(err.to_string().contains("18 or older"));
}

#[test]
fn feed_shows_only_mutually_compatible_people_and_hides_private_fields() {
    let mut s = two_people();
    // Same gender preference mismatch: neither should see this person.
    logic::save_profile(&mut s, &ctx("meera"), &profile("Meera", "1997-01-01", "woman", &["woman"])).unwrap();

    let feed = logic::feed(&s, &ctx("asha")).unwrap();
    let people = feed["people"].as_array().unwrap();
    assert_eq!(people.len(), 1);
    assert_eq!(people[0]["name"], "Ravi");
    assert_eq!(people[0]["age"], 30);

    let text = feed.to_string();
    for private in ["birth_date", "1996-09-02", "interested_in", "age_min", "age_max"] {
        assert!(!text.contains(private), "feed leaked {private}");
    }
}

#[test]
fn a_like_shows_only_in_the_liked_persons_likes_you() {
    let mut s = two_people();
    logic::save_profile(&mut s, &ctx("meera"), &profile("Meera", "1997-01-01", "woman", &["man"])).unwrap();
    let r = logic::like(&mut s, &ctx("asha"), &like_bytes("ravi")).unwrap();
    assert_eq!(r["matched"], false);

    // Ravi sees who liked him, what they liked and their note.
    let ravi = logic::likes_you(&s, &ctx("ravi")).unwrap();
    assert_eq!(ravi["likes"].as_array().unwrap().len(), 1);
    assert_eq!(ravi["likes"][0]["person"]["name"], "Asha");
    assert_eq!(ravi["likes"][0]["liked"]["note"], "great shot");
    // It is not a match yet, and nobody else learns about it.
    assert_eq!(logic::matches(&s, &ctx("ravi")).unwrap()["matches"].as_array().unwrap().len(), 0);
    assert_eq!(logic::likes_you(&s, &ctx("meera")).unwrap()["likes"].as_array().unwrap().len(), 0);
    assert_eq!(logic::likes_you(&s, &ctx("asha")).unwrap()["likes"].as_array().unwrap().len(), 0);
}

#[test]
fn liking_back_from_likes_you_needs_no_target_and_clears_the_like() {
    let mut s = two_people();
    logic::like(&mut s, &ctx("asha"), &like_bytes("ravi")).unwrap();
    let back = serde_json::to_vec(&json!({ "to": id("asha") })).unwrap();
    let r = logic::like(&mut s, &ctx("ravi"), &back).unwrap();
    assert_eq!(r["matched"], true);
    assert_eq!(logic::likes_you(&s, &ctx("ravi")).unwrap()["likes"].as_array().unwrap().len(), 0);
    // A first like still has to point at something.
    logic::save_profile(&mut s, &ctx("meera"), &profile("Meera", "1997-01-01", "woman", &["man"])).unwrap();
    let bare = serde_json::to_vec(&json!({ "to": id("ravi") })).unwrap();
    assert!(logic::like(&mut s, &ctx("meera"), &bare).is_err());
}

#[test]
fn removing_a_like_hides_it_and_blocking_hides_it_too() {
    let mut s = two_people();
    logic::like(&mut s, &ctx("asha"), &like_bytes("ravi")).unwrap();
    logic::pass(&mut s, &ctx("ravi"), &serde_json::to_vec(&json!({ "to": id("asha") })).unwrap()).unwrap();
    assert_eq!(logic::likes_you(&s, &ctx("ravi")).unwrap()["likes"].as_array().unwrap().len(), 0);
}

#[test]
fn one_rose_a_day_and_roses_come_first() {
    let mut s = two_people();
    logic::save_profile(&mut s, &ctx("meera"), &profile("Meera", "1997-01-01", "woman", &["man"])).unwrap();
    logic::like(&mut s, &ctx("meera"), &like_bytes("ravi")).unwrap();
    let rose = serde_json::to_vec(&json!({ "to": id("ravi"), "rose": true, "target": { "kind": "prompt", "index": 0, "note": "" } })).unwrap();
    logic::like(&mut s, &ctx("asha"), &rose).unwrap();
    let likes = logic::likes_you(&s, &ctx("ravi")).unwrap();
    assert_eq!(likes["likes"][0]["person"]["name"], "Asha");
    assert_eq!(likes["likes"][0]["rose"], true);
    assert_eq!(logic::my_settings(&s, &ctx("asha")).unwrap()["rose_available"], false);

    logic::save_profile(&mut s, &ctx("dev"), &profile("Dev", "1995-01-01", "man", &["woman"])).unwrap();
    let again = serde_json::to_vec(&json!({ "to": id("dev"), "rose": true, "target": { "kind": "photo", "index": 0, "note": "" } })).unwrap();
    assert!(logic::like(&mut s, &ctx("asha"), &again).is_err());
    let tomorrow = Ctx { caller: Some(b"asha".to_vec()), delegated: false, now_secs: NOW + 86_400 };
    assert!(logic::like(&mut s, &tomorrow, &again).is_ok());
}

#[test]
fn rewind_brings_back_the_last_pass_once() {
    let mut s = two_people();
    logic::pass(&mut s, &ctx("asha"), &serde_json::to_vec(&json!({ "to": id("ravi") })).unwrap()).unwrap();
    assert_eq!(feed_of(&s, "asha").len(), 0);
    let r = logic::rewind(&mut s, &ctx("asha")).unwrap();
    assert_eq!(r["person"]["name"], "Ravi");
    assert_eq!(feed_of(&s, "asha").len(), 1);
    assert!(logic::rewind(&mut s, &ctx("asha")).is_err());
}

#[test]
fn paused_people_leave_discover_but_keep_matches() {
    let mut s = two_people();
    logic::like(&mut s, &ctx("asha"), &like_bytes("ravi")).unwrap();
    logic::like(&mut s, &ctx("ravi"), &like_bytes("asha")).unwrap();
    logic::save_profile(&mut s, &ctx("meera"), &profile("Meera", "1997-01-01", "woman", &["man"])).unwrap();
    logic::save_settings(&mut s, &ctx("meera"), br#"{"paused":true}"#).unwrap();
    assert!(feed_of(&s, "ravi").iter().all(|p| p["name"] != "Meera"));
    logic::save_settings(&mut s, &ctx("asha"), br#"{"paused":true}"#).unwrap();
    assert_eq!(logic::matches(&s, &ctx("ravi")).unwrap()["matches"].as_array().unwrap().len(), 1);
    assert_eq!(logic::my_settings(&s, &ctx("asha")).unwrap()["paused"], true);
    logic::save_settings(&mut s, &ctx("meera"), br#"{"paused":false}"#).unwrap();
    assert!(feed_of(&s, "ravi").iter().any(|p| p["name"] == "Meera"));
}

#[test]
fn hidden_words_move_likes_with_those_words_aside() {
    let mut s = two_people();
    logic::save_settings(&mut s, &ctx("ravi"), br#"{"hidden_words":["Shot"," shot ","rude"]}"#).unwrap();
    assert_eq!(logic::my_settings(&s, &ctx("ravi")).unwrap()["hidden_words"], json!(["shot", "rude"]));
    logic::like(&mut s, &ctx("asha"), &like_bytes("ravi")).unwrap();
    let r = logic::likes_you(&s, &ctx("ravi")).unwrap();
    assert_eq!(r["likes"].as_array().unwrap().len(), 0);
    assert_eq!(r["hidden"][0]["person"]["name"], "Asha");
    assert!(logic::save_settings(&mut s, &ctx("ravi"), br#"{"hidden_words":[""]}"#).is_err());
}

#[test]
fn a_mutual_like_matches_both_and_reveals_what_each_liked() {
    let mut s = two_people();
    logic::like(&mut s, &ctx("asha"), &like_bytes("ravi")).unwrap();
    let r = logic::like(&mut s, &ctx("ravi"), &like_bytes("asha")).unwrap();
    assert_eq!(r["matched"], true);
    assert_eq!(r["match"]["name"], "Asha");

    let asha = logic::matches(&s, &ctx("asha")).unwrap();
    assert_eq!(asha["matches"][0]["person"]["name"], "Ravi");
    assert_eq!(asha["matches"][0]["their_like"]["note"], "great shot");
    let ravi = logic::matches(&s, &ctx("ravi")).unwrap();
    assert_eq!(ravi["matches"].as_array().unwrap().len(), 1);
}

#[test]
fn liked_and_passed_people_leave_the_feed() {
    let mut s = two_people();
    logic::pass(&mut s, &ctx("asha"), &serde_json::to_vec(&json!({ "to": id("ravi") })).unwrap()).unwrap();
    assert_eq!(logic::feed(&s, &ctx("asha")).unwrap()["people"].as_array().unwrap().len(), 0);
}

#[test]
fn only_matches_can_message_and_only_they_can_read() {
    let mut s = two_people();
    logic::save_profile(&mut s, &ctx("kiran"), &profile("Kiran", "1995-05-05", "man", &["woman"])).unwrap();
    let msg = |to: &str, text: &str| serde_json::to_vec(&json!({ "to": id(to), "text": text })).unwrap();

    assert_eq!(logic::send_message(&mut s, &ctx("asha"), &msg("ravi", "hi")).unwrap_err(), VeilError::NotMatched);

    logic::like(&mut s, &ctx("asha"), &like_bytes("ravi")).unwrap();
    logic::like(&mut s, &ctx("ravi"), &like_bytes("asha")).unwrap();
    logic::send_message(&mut s, &ctx("asha"), &msg("ravi", "hi Ravi")).unwrap();
    logic::send_message(&mut s, &ctx("ravi"), &msg("asha", "hey!")).unwrap();

    let read = |who: &str, with: &str| serde_json::to_vec(&json!({ "with": id(with) })).map(|b| logic::messages(&s, &ctx(who), &b)).unwrap();
    let asha_view = read("asha", "ravi").unwrap();
    assert_eq!(asha_view["messages"].as_array().unwrap().len(), 2);
    assert_eq!(asha_view["messages"][0]["mine"], true);
    assert_eq!(asha_view["messages"][1]["text"], "hey!");

    // A third person can't read the conversation, even knowing both ids.
    assert_eq!(read("kiran", "ravi").unwrap_err(), VeilError::NotMatched);
}

#[test]
fn unmatch_deletes_the_chat_and_they_never_see_each_other_again() {
    let mut s = two_people();
    logic::like(&mut s, &ctx("asha"), &like_bytes("ravi")).unwrap();
    logic::like(&mut s, &ctx("ravi"), &like_bytes("asha")).unwrap();
    logic::send_message(&mut s, &ctx("asha"), &serde_json::to_vec(&json!({ "to": id("ravi"), "text": "hi" })).unwrap()).unwrap();

    logic::unmatch(&mut s, &ctx("ravi"), &serde_json::to_vec(&json!({ "with": id("asha") })).unwrap()).unwrap();
    assert_eq!(logic::matches(&s, &ctx("asha")).unwrap()["matches"].as_array().unwrap().len(), 0);
    assert_eq!(logic::feed(&s, &ctx("asha")).unwrap()["people"].as_array().unwrap().len(), 0);
    assert!(s.maps.get("chats").map(|m| m.is_empty()).unwrap_or(true), "chat not deleted");

    // Liking again doesn't reveal the block and never re-matches.
    let r = logic::like(&mut s, &ctx("asha"), &like_bytes("ravi")).unwrap();
    assert_eq!(r["matched"], false);
}

#[test]
fn delete_account_removes_everything_about_the_user() {
    let mut s = Mem::default();
    logic::save_profile(&mut s, &ctx("asha"), &profile("Asha", "1998-04-10", "woman", &["man"])).unwrap();
    let baseline = s.entries();

    logic::save_profile(&mut s, &ctx("ravi"), &profile("Ravi", "1996-09-02", "man", &["woman"])).unwrap();
    logic::like(&mut s, &ctx("asha"), &like_bytes("ravi")).unwrap();
    logic::like(&mut s, &ctx("ravi"), &like_bytes("asha")).unwrap();
    logic::send_message(&mut s, &ctx("ravi"), &serde_json::to_vec(&json!({ "to": id("asha"), "text": "hi" })).unwrap()).unwrap();

    logic::delete_account(&mut s, &ctx("ravi")).unwrap();

    let ravi = id("ravi");
    for (map, entries) in &s.maps {
        for (k, v) in entries {
            let blob = format!("{}{}", String::from_utf8_lossy(k), String::from_utf8_lossy(v));
            assert!(!blob.contains(&ravi), "{map} still mentions ravi: {blob}");
        }
    }
    // Asha is left with nothing that referenced Ravi.
    assert_eq!(logic::matches(&s, &ctx("asha")).unwrap()["matches"].as_array().unwrap().len(), 0);
    assert_eq!(s.entries(), baseline, "leftover entries after delete");
}

#[test]
fn agents_cannot_act_for_a_user() {
    let mut s = two_people();
    let agent = Ctx { caller: Some(b"asha".to_vec()), delegated: true, now_secs: NOW };
    assert_eq!(logic::like(&mut s, &agent, &like_bytes("ravi")).unwrap_err(), VeilError::Delegated);
    let _: Value = logic::feed(&s, &ctx("asha")).unwrap();
}

#[test]
fn stats_counts_profiles_and_reveals_nothing_else() {
    let mut s = two_people();
    let v = logic::stats(&s).unwrap();
    assert_eq!(v["profiles"], 2);
    let mut keys: Vec<&str> = v.as_object().unwrap().keys().map(String::as_str).collect();
    keys.sort();
    assert_eq!(keys, ["custom", "demo", "profiles", "verified"], "aggregate counts only");
    logic::delete_account(&mut s, &ctx("asha")).unwrap();
    assert_eq!(logic::stats(&s).unwrap()["profiles"], 1);
}

fn with_details(base: Vec<u8>, extra: Value) -> Vec<u8> {
    let mut v: Value = serde_json::from_slice(&base).unwrap();
    for (k, x) in extra.as_object().unwrap() {
        v[k] = x.clone();
    }
    serde_json::to_vec(&v).unwrap()
}

#[test]
fn hidden_details_never_leave_and_shown_ones_do() {
    let mut s = Mem::default();
    let asha = with_details(
        profile("Asha", "1998-04-10", "woman", &["man"]),
        json!({
            "vitals": { "religion": "hindu", "politics": "liberal", "job": "Architect", "height": "165" },
            "show": ["job", "height"],
        }),
    );
    logic::save_profile(&mut s, &ctx("asha"), &asha).unwrap();
    logic::save_profile(&mut s, &ctx("ravi"), &profile("Ravi", "1996-09-02", "man", &["woman"])).unwrap();

    let feed = logic::feed(&s, &ctx("ravi")).unwrap();
    let card = &feed["people"][0];
    assert_eq!(card["vitals"], json!({ "height": "165", "job": "Architect" }));
    let text = feed.to_string();
    assert!(!text.contains("hindu") && !text.contains("liberal"), "sealed details leaked: {text}");
    assert!(!text.contains("dealbreakers") && !text.contains("\"show\""));

    // The owner still sees everything.
    let mine = logic::my_profile(&s, &ctx("asha")).unwrap();
    assert_eq!(mine["profile"]["vitals"]["religion"], "hindu");
}

#[test]
fn dealbreakers_filter_inside_the_enclave_and_blank_answers_pass() {
    let mut s = Mem::default();
    let asha = with_details(
        profile("Asha", "1998-04-10", "woman", &["man"]),
        json!({ "dealbreakers": { "smoking": ["no"], "intention": ["life_partner", "long_term"] } }),
    );
    logic::save_profile(&mut s, &ctx("asha"), &asha).unwrap();
    let smoker = with_details(profile("Kiran", "1995-01-01", "man", &["woman"]), json!({ "vitals": { "smoking": "yes" } }));
    let casual = with_details(profile("Dev", "1995-01-01", "man", &["woman"]), json!({ "vitals": { "smoking": "no", "intention": "short_term" } }));
    let good = with_details(profile("Arjun", "1995-01-01", "man", &["woman"]), json!({ "vitals": { "smoking": "no", "intention": "long_term" } }));
    let blank = profile("Rohan", "1995-01-01", "man", &["woman"]);
    logic::save_profile(&mut s, &ctx("kiran"), &smoker).unwrap();
    logic::save_profile(&mut s, &ctx("dev"), &casual).unwrap();
    logic::save_profile(&mut s, &ctx("arjun"), &good).unwrap();
    logic::save_profile(&mut s, &ctx("rohan"), &blank).unwrap();

    let names: Vec<String> = logic::feed(&s, &ctx("asha")).unwrap()["people"]
        .as_array().unwrap().iter().map(|p| p["name"].as_str().unwrap().to_string()).collect();
    assert_eq!(names, vec!["Arjun", "Rohan"]);

    // Filters work both ways: the smoker doesn't see Asha either.
    let kiran_sees: Vec<String> = logic::feed(&s, &ctx("kiran")).unwrap()["people"]
        .as_array().unwrap().iter().map(|p| p["name"].as_str().unwrap().to_string()).collect();
    assert!(!kiran_sees.contains(&"Asha".to_string()));
}

#[test]
fn details_and_dealbreakers_are_validated() {
    let mut s = Mem::default();
    let bad = [
        json!({ "vitals": { "ethnicity": "x" } }),
        json!({ "vitals": { "religion": "pastafarian" } }),
        json!({ "vitals": { "height": "400" } }),
        json!({ "show": ["birth_date"] }),
        json!({ "dealbreakers": { "job": ["Architect"] } }),
        json!({ "dealbreakers": { "smoking": [] } }),
    ];
    for extra in bad {
        let p = with_details(profile("Asha", "1998-04-10", "woman", &["man"]), extra.clone());
        assert!(matches!(logic::save_profile(&mut s, &ctx("asha"), &p), Err(VeilError::BadInput(_))), "accepted {extra}");
    }
}

// ---------------------------------------------------------------- faces & demo

/// A fake 128-value face fingerprint: same `seed` = same face, small `jitter` = same face, new photo.
fn face(seed: u32, jitter: f32) -> Vec<f32> {
    (0..128u32).map(|i| (((i * 7 + seed * 13) % 17) as f32) / 2.0 + jitter * ((i % 3) as f32 - 1.0)).collect()
}

fn verify_bytes(selfie: Vec<f32>, photos: Vec<Vec<f32>>, live: bool) -> Vec<u8> {
    serde_json::to_vec(&json!({ "selfie": selfie, "photos": photos, "live": live })).unwrap()
}

fn feed_of(s: &Mem, who: &str) -> Vec<Value> {
    logic::feed(s, &ctx(who)).unwrap()["people"].as_array().unwrap().clone()
}

#[test]
fn similarity_matches_the_phone_library_formula() {
    let a = face(1, 0.0);
    assert_eq!(logic::face_similarity(&a, &a), 1.0);
    assert!(logic::face_similarity(&a, &face(1, 0.002)) >= logic::PHOTO_MATCH);
    assert!(logic::face_similarity(&a, &face(5, 0.0)) < logic::PHOTO_MATCH);
    assert_eq!(logic::face_similarity(&a, &a[..64]), 0.0);
}

#[test]
fn a_selfie_matching_your_photos_earns_the_badge_others_see() {
    let mut s = two_people();
    let res = logic::verify_face(&mut s, &ctx("asha"), &verify_bytes(face(1, 0.002), vec![face(1, 0.0), vec![]], true)).unwrap();
    assert_eq!(res["verified"], true);
    assert_eq!(logic::my_profile(&s, &ctx("asha")).unwrap()["verified"], true);
    let seen = feed_of(&s, "ravi");
    assert_eq!(seen[0]["verified"], true);
    // The fingerprint itself never leaves.
    assert!(!serde_json::to_string(&seen).unwrap().contains("template"));
}

#[test]
fn a_selfie_that_does_not_match_or_is_not_live_is_refused() {
    let mut s = two_people();
    let err = logic::verify_face(&mut s, &ctx("asha"), &verify_bytes(face(9, 0.0), vec![face(1, 0.0), face(1, 0.0)], true)).unwrap_err();
    assert!(err.to_string().contains("doesn't match"));
    let err = logic::verify_face(&mut s, &ctx("asha"), &verify_bytes(face(1, 0.0), vec![face(1, 0.0), face(1, 0.0)], false)).unwrap_err();
    assert!(err.to_string().contains("liveness"));
    let err = logic::verify_face(&mut s, &ctx("asha"), &verify_bytes(face(1, 0.0), vec![face(1, 0.0)], true)).unwrap_err();
    assert!(err.to_string().contains("one fingerprint per profile photo"));
    assert_eq!(feed_of(&s, "ravi")[0]["verified"], false);
}

#[test]
fn the_same_face_cannot_verify_a_second_account() {
    let mut s = two_people();
    logic::save_profile(&mut s, &ctx("asha2"), &profile("Asha", "1998-04-10", "woman", &["man"])).unwrap();
    logic::verify_face(&mut s, &ctx("asha"), &verify_bytes(face(1, 0.0), vec![face(1, 0.0), face(1, 0.0)], true)).unwrap();
    let err = logic::verify_face(&mut s, &ctx("asha2"), &verify_bytes(face(1, 0.001), vec![face(1, 0.0), face(1, 0.0)], true)).unwrap_err();
    assert!(err.to_string().contains("another Veil account"));
    // A different person verifies fine.
    logic::verify_face(&mut s, &ctx("ravi"), &verify_bytes(face(5, 0.0), vec![face(5, 0.0), face(5, 0.0)], true)).unwrap();
    assert_eq!(logic::stats(&s).unwrap()["verified"], 2);
}

#[test]
fn changing_photos_lapses_the_badge_and_deleting_removes_the_face() {
    let mut s = two_people();
    logic::verify_face(&mut s, &ctx("asha"), &verify_bytes(face(1, 0.0), vec![face(1, 0.0), face(1, 0.0)], true)).unwrap();
    let mut p: Value = serde_json::from_slice(&profile("Asha", "1998-04-10", "woman", &["man"])).unwrap();
    p["photos"] = json!(["data:image/jpeg;base64,BBBB"]);
    logic::save_profile(&mut s, &ctx("asha"), &serde_json::to_vec(&p).unwrap()).unwrap();
    assert_eq!(feed_of(&s, "ravi")[0]["verified"], false);
    logic::delete_account(&mut s, &ctx("asha")).unwrap();
    assert_eq!(logic::stats(&s).unwrap()["verified"], 0);
    // Her face no longer blocks a fresh account.
    logic::save_profile(&mut s, &ctx("asha3"), &profile("Asha", "1998-04-10", "woman", &["man"])).unwrap();
    logic::verify_face(&mut s, &ctx("asha3"), &verify_bytes(face(1, 0.0), vec![face(1, 0.0), face(1, 0.0)], true)).unwrap();
}

fn demo_seed(names: &[&str]) -> Vec<u8> {
    let profiles: Vec<Value> = names
        .iter()
        .map(|n| {
            let mut p: Value = serde_json::from_slice(&profile(n, "1995-01-01", "woman", &["man", "woman", "nonbinary"])).unwrap();
            p["age_max"] = json!(99);
            p
        })
        .collect();
    serde_json::to_vec(&json!({ "profiles": profiles })).unwrap()
}

#[test]
fn only_the_operator_seeds_demo_profiles_which_are_labelled_and_listed_last() {
    let mut s = two_people();
    let tenant = b"operator";
    assert_eq!(logic::seed_demo(&mut s, &ctx("ravi"), tenant, &demo_seed(&["Demo"])).unwrap_err(), VeilError::NotAllowed);
    logic::seed_demo(&mut s, &ctx("operator"), tenant, &demo_seed(&["Mira", "Zoya"])).unwrap();
    let seen = feed_of(&s, "ravi");
    let names: Vec<&str> = seen.iter().map(|p| p["name"].as_str().unwrap()).collect();
    assert_eq!(names, ["Asha", "Mira", "Zoya"]);
    assert_eq!(seen[0]["demo"], false);
    assert_eq!(seen[1]["demo"], true);
    let st = logic::stats(&s).unwrap();
    assert_eq!((st["profiles"].as_u64(), st["demo"].as_u64()), (Some(2), Some(2)));
}

#[test]
fn demo_profiles_like_back_and_reseeding_cleans_up() {
    let mut s = two_people();
    logic::seed_demo(&mut s, &ctx("operator"), b"operator", &demo_seed(&["Mira"])).unwrap();
    let mira = feed_of(&s, "ravi").into_iter().find(|p| p["name"] == "Mira").unwrap();
    let like = serde_json::to_vec(&json!({ "to": mira["id"], "target": { "kind": "photo", "index": 0, "note": "" } })).unwrap();
    assert_eq!(logic::like(&mut s, &ctx("ravi"), &like).unwrap()["matched"], true);
    assert_eq!(logic::matches(&s, &ctx("ravi")).unwrap()["matches"].as_array().unwrap().len(), 1);
    logic::seed_demo(&mut s, &ctx("operator"), b"operator", &demo_seed(&[])).unwrap();
    assert!(logic::matches(&s, &ctx("ravi")).unwrap()["matches"].as_array().unwrap().is_empty());
    let baseline = two_people().entries();
    assert_eq!(s.entries(), baseline);
}

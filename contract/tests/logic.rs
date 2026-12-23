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
fn a_one_sided_like_is_never_revealed() {
    let mut s = two_people();
    let r = logic::like(&mut s, &ctx("asha"), &like_bytes("ravi")).unwrap();
    assert_eq!(r["matched"], false);

    // Ravi sees nothing that says Asha liked him.
    let ravi_matches = logic::matches(&s, &ctx("ravi")).unwrap();
    assert_eq!(ravi_matches["matches"].as_array().unwrap().len(), 0);
    let ravi_feed = logic::feed(&s, &ctx("ravi")).unwrap();
    assert!(!ravi_feed.to_string().contains("great shot"));
    // Asha still appears to him exactly as before, so the like can't be inferred.
    assert_eq!(ravi_feed["people"][0]["name"], "Asha");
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
    assert_eq!(v.as_object().unwrap().len(), 2, "only profiles + custom");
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

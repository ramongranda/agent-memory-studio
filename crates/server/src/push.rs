// Device registrations live only for the lifetime of a read-only pair server.
use axum::http::StatusCode;
use jsonwebtoken::{encode, Algorithm, EncodingKey, Header};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    env, fs,
    sync::{Arc, Mutex},
    time::Duration,
};

#[derive(Deserialize, Clone, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Subscription {
    platform: String,
    token: String,
    mode: u8,
    from: u8,
    until: u8,
    offset: i32,
}
impl Subscription {
    fn valid(&self) -> bool {
        self.mode <= 2
            && self.from < 24
            && self.until < 24
            && (-720..=840).contains(&self.offset)
            && match self.platform.as_str() {
                "apns" => {
                    (32..=256).contains(&self.token.len())
                        && self.token.len().is_multiple_of(2)
                        && self.token.bytes().all(|c| c.is_ascii_hexdigit())
                }
                "fcm" => {
                    (20..=4096).contains(&self.token.len())
                        && self
                            .token
                            .bytes()
                            .all(|c| c.is_ascii_alphanumeric() || b"-_:.".contains(&c))
                }
                _ => false,
            }
    }
    fn allows(&self, now: i64, failed: bool) -> bool {
        let hour = (now / 60 + i64::from(self.offset)).rem_euclid(1440) / 60;
        let (start, end) = (i64::from(self.from), i64::from(self.until));
        let quiet = if start <= end {
            hour >= start && hour < end
        } else {
            hour >= start || hour < end
        };
        !quiet && (self.mode == 2 || self.mode == 1 && failed)
    }
}
struct Provider {
    key: EncodingKey,
    issuer: String,
    kid: Option<String>,
    base: String,
}
fn credential(key: &str) -> Option<Vec<u8>> {
    let path = std::path::PathBuf::from(env::var_os(key)?);
    let meta = path.symlink_metadata().ok()?;
    if !path.is_absolute() || !meta.is_file() || meta.len() > 64 * 1024 {
        return None;
    }
    fs::read(path).ok()
}
fn providers() -> HashMap<String, Provider> {
    let mut providers = HashMap::new();
    if let (Some(key), Ok(team), Ok(kid), Ok(environment)) = (
        credential("STUDIO_APNS_KEY"),
        env::var("STUDIO_APNS_TEAM"),
        env::var("STUDIO_APNS_KID"),
        env::var("STUDIO_APNS_ENV"),
    ) {
        if let Ok(key) = EncodingKey::from_ec_pem(&key) {
            if matches!(environment.as_str(), "production" | "sandbox")
                && !team.is_empty()
                && !kid.is_empty()
            {
                let base = if environment == "production" {
                    "https://api.push.apple.com"
                } else {
                    "https://api.sandbox.push.apple.com"
                };
                providers.insert(
                    "apns".into(),
                    Provider {
                        key,
                        issuer: team,
                        kid: Some(kid),
                        base: base.into(),
                    },
                );
            }
        }
    }
    if let Some(data) =
        credential("STUDIO_FCM_CREDENTIALS").and_then(|b| serde_json::from_slice::<Value>(&b).ok())
    {
        if let (Some(email), Some(project), Some(key)) = (
            data["client_email"].as_str(),
            data["project_id"].as_str(),
            data["private_key"].as_str(),
        ) {
            if let Ok(key) = EncodingKey::from_rsa_pem(key.as_bytes()) {
                if !project.is_empty()
                    && project
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || c == b'-')
                {
                    providers.insert(
                        "fcm".into(),
                        Provider {
                            key,
                            issuer: email.into(),
                            kid: None,
                            base: format!(
                                "https://fcm.googleapis.com/v1/projects/{project}/messages:send"
                            ),
                        },
                    );
                }
            }
        }
    }
    providers
}

const OAUTH: &str = "https://oauth2.googleapis.com/token";
impl Provider {
    async fn authorize(&self, http: &reqwest::Client, now: i64) -> Option<String> {
        if let Some(kid) = &self.kid {
            let mut header = Header::new(Algorithm::ES256);
            header.kid = Some(kid.clone());
            return encode(&header, &json!({"iss":self.issuer,"iat":now}), &self.key).ok();
        }
        let assertion=encode(&Header::new(Algorithm::RS256),&json!({"iss":self.issuer,"aud":OAUTH,"iat":now,"exp":now+3600,"scope":"https://www.googleapis.com/auth/firebase.messaging"}),&self.key).ok()?;
        let result = http
            .post(OAUTH)
            .form(&[
                ("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer"),
                ("assertion", &assertion),
            ])
            .send()
            .await
            .ok()?
            .error_for_status()
            .ok()?
            .json::<Value>()
            .await
            .ok()?;
        Some(result["access_token"].as_str()?.to_owned())
    }
    fn request(&self, http: &reqwest::Client, sub: &Subscription) -> reqwest::RequestBuilder {
        let alert = json!({"title":"Agent Memory Studio","body":"Hay novedades. Abre Studio para revisarlas."});
        if self.kid.is_some() {
            http.post(format!("{}/3/device/{}", self.base, sub.token))
                .version(reqwest::Version::HTTP_2)
                .header("apns-topic", "io.github.ramongranda.amk")
                .header("apns-push-type", "alert")
                .header("apns-expiration", "0")
                .header("apns-collapse-id", "studio-activity")
                .json(&json!({"aps":{"alert":alert}}))
        } else {
            http.post(&self.base).json(&json!({"message":{"token":sub.token,"notification":alert,
            "android":{"priority":"HIGH","ttl":"0s","collapse_key":"studio-activity","notification":{"tag":"studio-activity"}}}}))
        }
    }
}

#[derive(Clone, Default)]
pub struct Push {
    providers: Arc<HashMap<String, Provider>>,
    devices: Arc<Mutex<HashMap<String, Subscription>>>,
}
impl Push {
    pub fn new() -> Self {
        Self {
            providers: Arc::new(providers()),
            ..Self::default()
        }
    }
    pub fn channels(&self) -> Vec<&str> {
        self.providers.keys().map(String::as_str).collect()
    }
    pub fn update(&self, bytes: &[u8]) -> StatusCode {
        let Ok(sub) = serde_json::from_slice::<Subscription>(bytes) else {
            return StatusCode::BAD_REQUEST;
        };
        if !sub.valid() {
            return StatusCode::BAD_REQUEST;
        }
        if !self.providers.contains_key(&sub.platform) {
            return StatusCode::SERVICE_UNAVAILABLE;
        }
        let mut devices = self.devices.lock().unwrap();
        if sub.mode == 0 {
            devices.remove(&sub.token);
        } else if devices.len() >= 8 && !devices.contains_key(&sub.token) {
            return StatusCode::TOO_MANY_REQUESTS;
        } else {
            devices.insert(sub.token.clone(), sub);
        }
        StatusCode::NO_CONTENT
    }
    pub async fn monitor(self) {
        if self.providers.is_empty() {
            return std::future::pending().await;
        }
        let Ok(http) = reqwest::Client::builder()
            .https_only(true)
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(8))
            .build()
        else {
            return;
        };
        let mut tokens = HashMap::<String, (i64, String)>::new();
        let mut previous = HashSet::new();
        let mut baseline = true;
        loop {
            let now = time::OffsetDateTime::now_utc().unix_timestamp();
            let data = amk_dashboard::live::snapshot(&Value::Null);
            let mut changes = vec![];
            let mut current = HashSet::new();
            for row in data["alerts"].as_array().into_iter().flatten() {
                let key =
                    json!([row["agent"], row["kind"], row["status"], row["updated"]]).to_string();
                if !baseline && !previous.contains(&key) {
                    changes.push(row["status"] == "failed");
                }
                current.insert(key);
            }
            previous = current;
            baseline = false;
            if !changes.is_empty() {
                let failed = changes.contains(&true);
                let subscriptions: Vec<_> =
                    self.devices.lock().unwrap().values().cloned().collect();
                for sub in subscriptions.into_iter().filter(|s| s.allows(now, failed)) {
                    let p = &self.providers[&sub.platform];
                    if tokens
                        .get(&sub.platform)
                        .is_none_or(|(expires, _)| now >= *expires)
                    {
                        let Some(auth) = p.authorize(&http, now).await else {
                            eprintln!("Push provider authorization unavailable");
                            continue;
                        };
                        tokens.insert(sub.platform.clone(), (now + 3000, auth));
                    }
                    if self.devices.lock().unwrap().get(&sub.token) != Some(&sub) {
                        continue;
                    }
                    let result = p
                        .request(&http, &sub)
                        .bearer_auth(&tokens[&sub.platform].1)
                        .send()
                        .await;
                    match result {
                        Ok(r) if r.status().is_success() => (),
                        Ok(r) if matches!(r.status().as_u16(), 404 | 410) => {
                            self.devices.lock().unwrap().remove(&sub.token);
                        }
                        _ => eprintln!("Push provider did not confirm delivery"),
                    }
                }
            }
            tokio::time::sleep(Duration::from_secs(5)).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sub() -> Subscription {
        Subscription {
            platform: "apns".into(),
            token: "a".repeat(64),
            mode: 1,
            from: 22,
            until: 7,
            offset: 60,
        }
    }
    #[test]
    fn validates_time_and_priority() {
        let mut device = sub();
        assert!(device.valid());
        assert!(!device.allows(21 * 3600, true));
        assert!(!device.allows(5 * 3600, true));
        assert!(device.allows(6 * 3600, true));
        assert!(!device.allows(6 * 3600, false));
        device.mode = 2;
        device.until = 22;
        assert!(device.allows(21 * 3600, false));
        device.offset = 1440;
        assert!(!device.valid());
        device.offset = 0;
        device.token = "/invalid".repeat(12);
        assert!(!device.valid());
    }
    fn provider(platform: &str) -> Provider {
        Provider {
            key: EncodingKey::from_secret(b"unused"),
            issuer: "unused".into(),
            kid: (platform == "apns").then(|| "test".into()),
            base: "https://example.invalid".into(),
        }
    }
    #[test]
    fn registration_is_bounded_and_revocable() {
        let push = Push {
            providers: Arc::new(HashMap::from([("apns".into(), provider("apns"))])),
            ..Push::default()
        };
        for n in 0..9 {
            let v = json!({"platform":"apns","token":format!("{n:064x}"),"mode":1,"from":7,"until":8,"offset":0});
            assert_eq!(
                push.update(v.to_string().as_bytes()),
                if n == 8 {
                    StatusCode::TOO_MANY_REQUESTS
                } else {
                    StatusCode::NO_CONTENT
                }
            );
        }
        let body = json!({"platform":"apns","token":"0".repeat(64),"mode":0,"from":0,"until":0,"offset":0});
        assert_eq!(
            push.update(body.to_string().as_bytes()),
            StatusCode::NO_CONTENT
        );
        assert_eq!(push.devices.lock().unwrap().len(), 7);
    }
    #[test]
    fn no_private_content_in_delivery_requests() {
        let client = reqwest::Client::new();
        for platform in ["apns", "fcm"] {
            let device = Subscription {
                platform: platform.into(),
                ..sub()
            };
            let request = provider(platform)
                .request(&client, &device)
                .build()
                .unwrap();
            let data: Value =
                serde_json::from_slice(request.body().unwrap().as_bytes().unwrap()).unwrap();
            let title = json!({"title":"Agent Memory Studio","body":"Hay novedades. Abre Studio para revisarlas."});
            if platform == "apns" {
                assert_eq!(request.version(), reqwest::Version::HTTP_2);
                assert_eq!(request.headers()["apns-expiration"], "0");
                assert_eq!(data, json!({"aps":{"alert":title}}));
            } else {
                assert_eq!(data["message"]["notification"], title);
                assert_eq!(data["message"]["android"]["ttl"], "0s");
                assert!(data["message"].get("data").is_none());
            }
        }
    }
}

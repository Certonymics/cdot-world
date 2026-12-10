import assert from "node:assert/strict";
import { createSign, X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { ALARM_KEY, handleSns, stringToSign, subjectPublicKeyInfo } from "../src/sns.ts";
import { memoryState, stubFetch } from "./helpers.ts";

// A throwaway self-signed key pair made for these tests, standing in for SNS's.
const KEY = readFileSync(new URL("./fixtures/sns-test-signing.key", import.meta.url), "utf8");
const CERT = readFileSync(new URL("./fixtures/sns-test-signing.pem", import.meta.url), "utf8");

const TOPIC = "arn:aws:sns:eu-west-2:111111111111:kyc-vault-prod-cdot-id-status";
const CERT_URL = "https://sns.eu-west-2.amazonaws.com/SimpleNotificationService-test.pem";
const SUBSCRIBE_URL = `https://sns.eu-west-2.amazonaws.com/?Action=ConfirmSubscription&TopicArn=${TOPIC}&Token=t`;

type Fields = Record<string, string>;

function signed(fields: Fields): string {
  const message = { TopicArn: TOPIC, SignatureVersion: "2", SigningCertURL: CERT_URL, ...fields };
  const signer = createSign("RSA-SHA256");
  signer.update(stringToSign(message as Parameters<typeof stringToSign>[0]));
  return JSON.stringify({ ...message, Signature: signer.sign(KEY, "base64") });
}

const alarmNotification = (state: string, time: string, extra: Fields = {}) =>
  signed({
    Type: "Notification",
    MessageId: crypto.randomUUID(),
    Subject: `ALARM: "kyc-vault-prod-cdot-id" in EU (London)`,
    Message: JSON.stringify({ AlarmName: "kyc-vault-prod-cdot-id", NewStateValue: state, StateChangeTime: time }),
    Timestamp: "2026-12-10T21:00:01.000Z",
    ...extra,
  });

let fetchStub: ReturnType<typeof stubFetch> | undefined;
afterEach(() => fetchStub?.restore());

const snsEndpoints = () =>
  stubFetch((request) => {
    if (request.url === CERT_URL) return new Response(CERT);
    if (request.url === SUBSCRIBE_URL) return new Response("<ConfirmSubscriptionResponse/>");
    return assert.fail(`unexpected request to ${request.url}`);
  });

describe("stringToSign", () => {
  // The formats in AWS's "Verifying the signatures of Amazon SNS messages".
  const common = { TopicArn: TOPIC, Timestamp: "2026-12-10T21:00:01.000Z", Signature: "", SignatureVersion: "2", SigningCertURL: CERT_URL };

  it("signs a notification's fields in AWS's order, Subject included when present", () => {
    const message = { ...common, Type: "Notification", MessageId: "m-1", Message: "{}", Subject: "ALARM" };
    assert.equal(
      stringToSign(message),
      `Message\n{}\nMessageId\nm-1\nSubject\nALARM\nTimestamp\n2026-12-10T21:00:01.000Z\nTopicArn\n${TOPIC}\nType\nNotification\n`,
    );
    const { Subject: _, ...withoutSubject } = message;
    assert.equal(
      stringToSign(withoutSubject),
      `Message\n{}\nMessageId\nm-1\nTimestamp\n2026-12-10T21:00:01.000Z\nTopicArn\n${TOPIC}\nType\nNotification\n`,
    );
  });

  it("signs a subscription confirmation's fields in AWS's order", () => {
    const message = { ...common, Type: "SubscriptionConfirmation", MessageId: "m-2", Message: "hi", SubscribeURL: SUBSCRIBE_URL, Token: "t" };
    assert.equal(
      stringToSign(message),
      `Message\nhi\nMessageId\nm-2\nSubscribeURL\n${SUBSCRIBE_URL}\nTimestamp\n2026-12-10T21:00:01.000Z\nToken\nt\nTopicArn\n${TOPIC}\nType\nSubscriptionConfirmation\n`,
    );
  });
});

describe("subjectPublicKeyInfo", () => {
  it("finds the certificate's public key", () => {
    const der = new Uint8Array(new X509Certificate(CERT).raw);
    const expected = new X509Certificate(CERT).publicKey.export({ type: "spki", format: "der" });
    assert.deepEqual(Buffer.from(subjectPublicKeyInfo(der)), expected);
  });
});

describe("handleSns", () => {
  it("records the alarm's new state from a signed notification", async () => {
    fetchStub = snsEndpoints();
    const store = memoryState();
    const response = await handleSns(alarmNotification("ALARM", "2026-12-10T21:00:00.000+0000"), TOPIC, store);
    assert.equal(response.status, 200);
    assert.deepEqual(JSON.parse(store.entries[ALARM_KEY]), {
      value: "ALARM",
      changedAt: Date.parse("2026-12-10T21:00:00.000Z"),
    });
  });

  it("keeps the later state when an earlier change arrives after it", async () => {
    fetchStub = snsEndpoints();
    const store = memoryState();
    await handleSns(alarmNotification("OK", "2026-12-10T21:05:00.000+0000"), TOPIC, store);
    await handleSns(alarmNotification("ALARM", "2026-12-10T21:00:00.000+0000"), TOPIC, store);
    assert.equal(JSON.parse(store.entries[ALARM_KEY]).value, "OK");
  });

  it("confirms its subscription through SNS", async () => {
    fetchStub = snsEndpoints();
    const confirmation = signed({
      Type: "SubscriptionConfirmation",
      MessageId: "m-1",
      Token: "t",
      Message: "You have chosen to subscribe to the topic.",
      SubscribeURL: SUBSCRIBE_URL,
      Timestamp: "2026-12-10T21:00:00.000Z",
    });
    const response = await handleSns(confirmation, TOPIC, memoryState());
    assert.equal(response.status, 200);
    assert.ok(fetchStub.requests.some((r) => r.url === SUBSCRIBE_URL));
  });

  it("refuses another topic before fetching anything", async () => {
    fetchStub = stubFetch(() => assert.fail("no request expected"));
    const response = await handleSns(alarmNotification("OK", "2026-12-10T21:00:00.000+0000"), "arn:aws:sns:eu-west-2:1:other", memoryState());
    assert.equal(response.status, 403);
  });

  it("refuses a message changed after signing", async () => {
    fetchStub = snsEndpoints();
    const message = JSON.parse(alarmNotification("ALARM", "2026-12-10T21:00:00.000+0000"));
    message.Message = message.Message.replace("ALARM", "OK");
    const store = memoryState();
    assert.equal((await handleSns(JSON.stringify(message), TOPIC, store)).status, 403);
    assert.equal(store.entries[ALARM_KEY], undefined);
  });

  it("refuses a signing certificate served from anywhere but SNS", async () => {
    fetchStub = stubFetch(() => assert.fail("no request expected"));
    const forged = alarmNotification("OK", "2026-12-10T21:00:00.000+0000", {});
    const message = { ...JSON.parse(forged), SigningCertURL: "https://sns.eu-west-2.amazonaws.com.evil.test/cert.pem" };
    assert.equal((await handleSns(JSON.stringify(message), TOPIC, memoryState())).status, 403);
  });

  it("refuses SHA1 signatures", async () => {
    fetchStub = snsEndpoints();
    const message = { ...JSON.parse(alarmNotification("OK", "2026-12-10T21:00:00.000+0000")), SignatureVersion: "1" };
    assert.equal((await handleSns(JSON.stringify(message), TOPIC, memoryState())).status, 403);
  });

  it("refuses a SubscribeURL outside SNS", async () => {
    fetchStub = snsEndpoints();
    const confirmation = signed({
      Type: "SubscriptionConfirmation",
      MessageId: "m-2",
      Token: "t",
      Message: "subscribe",
      SubscribeURL: "https://attacker.test/confirm",
      Timestamp: "2026-12-10T21:00:00.000Z",
    });
    assert.equal((await handleSns(confirmation, TOPIC, memoryState())).status, 403);
    assert.ok(!fetchStub.requests.some((r) => r.url.startsWith("https://attacker.test")));
  });
});

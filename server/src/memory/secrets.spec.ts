import assert from "node:assert/strict";
import { it } from "node:test";

import { holdsSecret } from "./secrets.ts";

it("tells a secret from a text about one", () => {
  for (const text of [
    "My card number is 4111 1111 1111 1111",
    "Visa 4111-1111-1111-1111",
    "card 4111  1111  1111  1111",
    "card 4111.1111.1111.1111",
    "card 4111\u00a01111\u00a01111\u00a01111",
    "card ४१११ ११११ ११११ ११११",
    "My ATM PIN is 4821",
    "atm pin It is 4821",
    "ATM ka PIN 4821",
    "1234 is my ATM pin",
    "My UPI PIN is 482193",
    "upi ka pin 4821 hai",
    "mera pin 4821 hai",
    "My MPIN is 4821",
    "मेरा यूपीआई पिन ४८२१ है",
    "OTP 493021",
    "otp is 4 9 3 0 2 1",
    "OTP: ४९३०२१",
    "verification code 493021",
    "cvv: 123",
    "मेरा ओटीपी 4821 है",
    "My bank password is Tiger@123",
    "mera password Tiger@123 hai",
    "password for my HDFC netbanking account with the customer id is Tiger@123",
    "netbanking password: 12345678",
    "password 123456",
    "pwd Tiger@123",
    "pass: Tiger@123",
    "My password is dolphinhouse",
    "पासवर्ड Tiger@123",
    "నా పాస్‌వర్డ్ Tiger@123",
    "என் கடவுச்சொல் Tiger@123",
    "My Aadhaar number is 2345 6789 0123",
    "mera aadhaar 2345-6789-0123 hai",
    "मेरा आधार २३४५ ६७८९ ०१२३ है",
    "pan_card: ABCPK1234L",
    "My PAN is abcpk1234l",
    "api key AKIAIOSFODNN7EXAMPLE",
  ]) {
    assert.ok(holdsSecret(text), text);
  }
  for (const text of [
    "Change my bank password by 5pm",
    "Change my password before 28-12-2026",
    "Change password every 90days",
    "My password is wrong, reset it tomorrow",
    "Reset the password for the wifi tomorrow",
    "Ask about the password of ria@example.com",
    "Pin up 100 posters",
    "Pinned the map on 14 March 2027",
    "My PIN code is 411001",
    "Lives at 12 MG Road, Bengaluru, Pin 560001",
    "मेरा पिन कोड 411001 है",
    "Call the plumber on +91 98765 43210",
    "Order 1234 5678 9012 3456 arrives on Monday",
    "Flight 6E 2341 lands at 14:20 on 28 Dec 2026",
    "Renew my Aadhaar card on 3 January 2027",
    "Salary is 1200000 a year, rent 25000",
    "The company was started in 2019 with 4500 people",
    "10 நிமிடம் பின் 500 ரூபாய் கொடு",
  ]) {
    assert.ok(!holdsSecret(text), text);
  }
});

it("knows an Aadhaar number by its check digit, without its name", () => {
  // Of a number and the nine beside it that end in another digit, one is right.
  const right = Array.from({ length: 10 }, (_, last) => `23456789012${last}`).filter((number) => holdsSecret(`Note ${number}`));
  assert.equal(right.length, 1);
  for (let last = 0; last < 10; last += 1) assert.ok(!holdsSecret(`Call Ravi on +91 98765 4321${last}`));
});

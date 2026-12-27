/** Where the digits of the scripts of India begin, so that ४८२१ is read as 4821. */
const ZEROS = [0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66];
/** Twelve or more, in whatever groups they are written. */
const LONG_NUMBER = /\d(?:[\s.-]{0,2}\d){11,18}/g;

/** A word of any script. `\b` knows only those of English. */
const word = (words: string) => String.raw`(?<![\p{L}\p{M}\p{N}])(?:${words})(?![\p{L}\p{M}\p{N}])`;
const CODE = String.raw`(?<!\d)\d(?:[ -]?\d){2,7}(?!\d)`;
const NOT_CODE = String.raw`(?!\s*(?:code|kod|कोड|కోడ్))`;
const PIN = `${word("pin|पिन|పిన్")}${NOT_CODE}`;
const OWNER = word("my|mera|meri|mere|मेरा|मेरी|atm|एटीएम|upi|यूपीआई|sim|card|debit|credit|bank|phone|locker");
const ONE_TIME = word("o\\.?t\\.?p|ओटीपी|ఓటీపీ|ஓடிபி|cvv2?|cvc|सीवीवी|m-?pin|tpin|one[- ]time (?:password|code)|(?:security|verification|login) code");
const PASSWORD = word("pass?word|paasword|passcode|passphrase|pwd|pass(?=\\s*[:=])|पासवर्ड|పాస్\\u200c?వర్డ్|ಪಾಸ್\\u200c?ವರ್ಡ್|கடவுச்சொல்|পাসওয়ার্ড|પાસવર્ડ");
const IS = String.raw`(?:is|hai|है|[:=])`;
/** Looks like a password, and not like an address, a date or "90days". */
const SECRET_WORD = String.raw`["'“]?(?!\S+@\S+\.\w)(?!\d+\p{L}+(?:\s|$))(?=\S*\p{L})(?=\S*[\d@#$%^&*!])\S{6,}`;

const SECRETS = [
  // With the code itself. A PIN code in India is where someone lives, and an address often has it as "Pin 560001".
  `${ONE_TIME}[^\\d\\n]{0,25}${CODE}`,
  `${OWNER}\\s+(?:(?:ka|ki|का|की)\\s+)?(?:(?:upi|atm|यूपीआई|एटीएम)\\s+)?${PIN}[^\\d\\n]{0,25}${CODE}`,
  `${PIN}(?:\\s+(?:number|no\\.?))?\\s*${IS}?\\s*(?<!\\d)\\d{4}(?!\\d)`,
  String.raw`(?<!\d)\d{3,8}\s+(?:is|hai)\s+(?:my|the|mera)\s+(?:\w+\s+)?(?:pin|otp|cvv)\b${NOT_CODE}`,
  // "Change my password" gives nothing away.
  `${PASSWORD}.{0,25}?[\\s:=]${SECRET_WORD}`,
  `${PASSWORD}.{0,60}?${IS}\\s*${SECRET_WORD}`,
  `${PASSWORD}\\s*${IS}?\\s*\\d{4,}(?![\\d/.-])`,
  // Also one that is only a word, as in "my password is hunter", but not "my password is wrong".
  String.raw`\b(?:my|mera|wifi|gmail|bank)\s+(?:\w+\s+)?password\s+(?:is|:|=)\s+(?!(?:wrong|expired|old|weak|not|the|too|in|on|safe|saved|stored|same|incorrect|required)\b)\S{4,}`,
  // A PAN, whose fourth letter says what kind of owner it has, and the keys of well-known services.
  String.raw`\b[a-z]{3}[abcfghljpt][a-z]\d{4}[a-z]\b`,
  String.raw`\b(?:sk-[\w-]{16,}|AKIA[0-9A-Z]{16}|gh[pousr]_\w{20,}|AIza[\w-]{30,})`,
].map((pattern) => new RegExp(pattern, "iu"));

const AADHAAR = /a+dh?a+r|आधार|ఆధార్|ஆதார்|uidai/iu;

/**
 * Whether a text gives away a password, a code, or the number of a card, an Aadhaar or a PAN. Nobody may read those in
 * what Dolphin remembers, whoever asked to save them.
 */
export function holdsSecret(raw: string): boolean {
  const text = withPlainDigits(raw);
  const numbers = (text.match(LONG_NUMBER) ?? []).map((number) => number.replace(/\D/g, ""));
  return numbers.some((digits) => isCardNumber(digits) || isAadhaar(digits, text)) || SECRETS.some((secret) => secret.test(text));
}

function withPlainDigits(text: string): string {
  return text.normalize("NFKC").replace(/\p{Nd}/gu, (digit) => {
    const code = digit.codePointAt(0) ?? 0;
    const zero = ZEROS.find((start) => code >= start && code < start + 10);
    return zero === undefined ? digit : String(code - zero);
  });
}

/** The check digit that every card number has, so that a phone or an order number is not taken for one. */
function isCardNumber(digits: string): boolean {
  if (digits.length < 13) return false;
  const sum = [...digits].reverse().reduce((total, digit, index) => {
    const value = Number(digit) * (index % 2 === 1 ? 2 : 1);
    return total + (value > 9 ? value - 9 : value);
  }, 0);
  return sum % 10 === 0;
}

/** An Aadhaar number has a check digit too, by the method of Verhoeff. Beside its name any will do. */
function isAadhaar(digits: string, text: string): boolean {
  if (digits.length !== 12 || !/^[2-9]/.test(digits)) return false;
  if (AADHAAR.test(text)) return true;
  // A mobile number with the code of India has as many.
  if (/^91[6-9]/.test(digits)) return false;
  // Turning and mirroring a pentagon, which is what the method counts with.
  const add = (a: number, b: number) => (a < 5 ? (b < 5 ? (a + b) % 5 : 5 + ((a + b) % 5)) : b < 5 ? 5 + ((a - b) % 5) : (a - b + 5) % 5);
  const swap = [1, 5, 7, 6, 2, 8, 3, 0, 9, 4];
  const sum = [...digits].reverse().reduce((total, digit, index) => {
    let value = Number(digit);
    for (let times = index % 8; times > 0; times -= 1) value = swap[value] ?? 0;
    return add(total, value);
  }, 0);
  return sum === 0;
}

/** Bangla wording for the warnings in the send window (owner's request). Unknown messages are shown as received. */
const RULES: [RegExp, (...m: string[]) => string][] = [
  [/^prepaid balance is too low: (৳[\d.,]*\d) would be reserved/i, (a) => `প্রিপেইড ব্যালেন্স কম: ${a} আটকে রাখা হবে। আজিজ বাজার অ্যাকাউন্টে টাকা যোগ করুন।`],
  [/^prepaid balance is too low/i, () => 'আজিজ বাজারের প্রিপেইড ব্যালেন্স কম। অ্যাকাউন্টে টাকা যোগ করুন।'],
  [/^(.*): Aziz Bazar no longer offers this product$/, (a) => `${a}: আজিজ বাজারে এই পণ্যটি আর নেই`],
  [/^(.*): choose a size\/colour that Aziz Bazar has/, (a) => `${a}: আজিজ বাজারে আছে এমন সাইজ/কালার বেছে নিন (অর্ডারের আইটেম এডিট করুন)`],
  [/^This order is already booked with your courier/, () => 'এই অর্ডার আপনার কুরিয়ারে বুক করা আছে: সেই পার্সেল আইডি দিয়ে পাঠান, অথবা আগে বুকিং বাতিল করুন'],
  [/^Choose the courier you booked/, () => 'কোন কুরিয়ারে বুক করেছেন সেটি লিখুন'],
  [/^Enter the parcel ID from your courier/, () => 'কুরিয়ার থেকে পাওয়া পার্সেল আইডি লিখুন'],
  [/^That parcel also holds your own products/, () => 'ওই পার্সেলে আপনার নিজের পণ্যও আছে। আজিজ বাজারের পণ্যের জন্য আলাদা পার্সেল বুক করুন'],
];

export function azBangla(message: string): string {
  for (const [pattern, say] of RULES) {
    const m = message.match(pattern);
    if (m) return say(...m.slice(1));
  }
  return message;
}

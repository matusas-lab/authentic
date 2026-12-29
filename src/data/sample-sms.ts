export interface SampleSms {
  bank: string;
  rawSms: string;
  note?: string;
}

export const SAMPLE_SMS: SampleSms[] = [
  {
    bank: "CBE",
    rawSms:
      "Dear Matusala Abrha Alemayoh A debit transaction of ETB 500.0. has occurred on your account 1****4623. Service charge of ETB 10.00 and VAT(15%) of ETB1.50 and Disaster Recovery(5%) of 0.50 with total of ETB512.00 .Your current balance is ETB10,081.92. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-hfHCxGvapvSqOuBol7fs  for feedback: https://forms.gle/kGNGQpG3mQCCk3iD6",
  },
  {
    bank: "CBE",
    rawSms:
      "Dear  Matusala Abrha Alemayoh You have successfully transferred ETB3000.00 from account 1***4623 to account 1***9867 (Abebayehu Deboch Debisa). Service charge of ETB 1.00 and VAT(15%) of ETB0.15 and Disaster Recovery(5%) of 0.05 with total of ETB3001.20 .Your current balance is ETB41,472.68. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-hfHCxG64qtwCxNvE8Ppu  for feedback: https://forms.gle/kGNGQpG3mQCCk3iD6",
  },
  {
    bank: "CBE",
    rawSms:
      "Dear Matusala Abrha Alemayoh You have received(Test) ETB 2,500.00 from account 1***8132 (Petros Abrha Alemayoh) to your account 1***4623. Your current balance is ETB2,695.27. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-hfHCxzIrFFkAajkLwkVD",

    note: "intentionally failed parse",
  },
  {
    bank: "CBE",
    rawSms:
      "Dear Matusala Abrha Alemayoh You have received(Test) ETB 2,500.00 from account 1***8132 (Petros Abrha Alemayoh) to your account. Your current balance is ETB2,695.27. Thanks for Banking with CBE. https://mbreciept.cbe.com.et/v2-hfHCxzIrFFkAajkLwkVD",

    note: "intentionally failed sms parse with no owner account #",
  },
  {
    bank: "CBE",
    rawSms:
      "Dear Matusala Abrha your Account 1****4623 has been debited with ETB 401.68. Your Current Balance is ETB 206.16. Thank you for Banking with CBE!. For feedback https://shorturl.at/auUX0 for Reciept https://apps.cbe.com.et:100/BranchReceipt/FT261292Q2DV&81714623",
  },
  {
    bank: "DashenBank",
    rawSms:
      "Dear customer, your account 5916****011 has been debited with 100.00 ETB on Telebirr account +251914220188 on 2026-06-09 at 03:31:55. A service fee of ETB 5.00, VAT of ETB 0.75 and DRRF fee of ETB 0.00 have been applied. Your remaining balance is 15950.73 ETB. Thank you for Using Dashen Bank USSD. https://receiptussd.dashensuperapp.com/receipt/916LTWS26160012X",
  },
  {
    bank: "DashenBank",
    rawSms:
      "Dear Customer, your account '5916****011' is debited with ETB 4,000.00 on 09/06/2026 at 08:46:30 PM. Your current balance is ETB 10,374.09. Dashen Bank - Always one step ahead!",
  },
  {
    bank: "DashenBank to Tb",
    rawSms:
      "Dear Feysel, you have successfully transferred ETB 2,000.00 from your account  2940****211 to Feysel Sied Ibrahim tele birr account +251986776393 on 2026-07-27 at 01:21:03 with transaction reference C12LTWI2620800WH.  The service charge is ETB 5, VAT (15%) ETB 0.75 and DRRF (5%) ETB 0.25. Your current balance is ETB 21,244.48. Download receipt:  = https://receipts.dashenbanksc.com/receipt/C12LTWI2620800WH. Share us your feedback:  https://forms.gle/mbzfguGEdytV5GKj Contact us on: 6333 Thank you for using Dashen Super app",
  },
  {
    bank: "If Reloading... ever hangs again after a Metro restart, force-stop the app once instead of repeatedly pressing r:",
    rawSms: "adb shell am force-stop com.matusalab.authentic",
  },
];

// Paste this into @sms_pattern.json file to pass for testing purpose
// {
//   "bankId": 1,
//   "senderId": "CBE",
//   "regex": "You\\s+have\\s+received\\(Test\\)\\s+ETB\\s*(?<amount>[\\d,]+(?:\\.\\d+)?)\\s+from\\s+account\\s+(?<senderAccount>[\\d\\*]+)\\s*\\((?<sender>[^)]+)\\)\\s+to\\s+your\\s+account\\s+(?<account>[\\d\\*]+)[\\s\\S]*?Your\\s+current\\s+balance\\s+is\\s+ETB\\s*(?<balance>[\\d,]+(?:\\.\\d+)?)[\\s\\S]*?https?:\\/\\/[^\\s\\/]+\\/(?<reference>[\\w\\-]+)",
//   "type": "CREDIT",
//   "description": "CBE Received(Test) from Account with Sender Name (Mbreciept URL)",
//   "refRequired": true,
//   "hasAccount": true,
//   "mapping": {
//     "amount": 1,
//     "senderAccount": 2,
//     "sender": 3,
//     "account": 4,
//     "balance": 5,
//     "reference": 6
//   }
// },

import { SmsMessageClassifier } from "../sms_message_classifier";

describe("SmsMessageClassifier (Totals 1:1 Parity)", () => {
  it("detects Telebirr ATM authorization notices and extracts secret code", () => {
    const authSms =
      "ATM withdrawal secret code is 849201. Please use this code to withdraw within 15 minutes.";
    expect(SmsMessageClassifier.isTelebirrAtmAuthorization(authSms)).toBe(true);
    expect(SmsMessageClassifier.telebirrAtmAuthorizationCode(authSms)).toBe(
      "849201",
    );
  });

  it("rejects non-ATM authorization messages", () => {
    const normalSms =
      "You have received ETB 500.00 from Abebe. Your balance is ETB 1,200.00.";
    expect(SmsMessageClassifier.isTelebirrAtmAuthorization(normalSms)).toBe(
      false,
    );
    expect(SmsMessageClassifier.telebirrAtmAuthorizationCode(normalSms)).toBeNull();
  });

  it("detects Telebirr airtime delivery receipt and extracts reference", () => {
    const airtimeEn =
      "You have received ETB 100.00 airtime from 0911223344. Your transaction number is AB123CD456. Thank you for using Telebirr.";
    expect(SmsMessageClassifier.isTelebirrAirtimeReceipt(airtimeEn)).toBe(true);
    expect(
      SmsMessageClassifier.telebirrAirtimeReceiptReference(airtimeEn),
    ).toBe("AB123CD456");

    const airtimeAm =
      "100.00 ብር የአየር ሰዓት ተሞልቶሎታል። የግብይት ቁጥርዎ ETB99887766 ነው።";
    expect(SmsMessageClassifier.isTelebirrAirtimeReceipt(airtimeAm)).toBe(true);
    expect(
      SmsMessageClassifier.telebirrAirtimeReceiptReference(airtimeAm),
    ).toBe("ETB99887766");
  });

  it("rejects standard financial messages from airtime receipt classifier", () => {
    const normalSms =
      "Dear customer, you transferred ETB 200.00 to account 100012345.";
    expect(SmsMessageClassifier.isTelebirrAirtimeReceipt(normalSms)).toBe(
      false,
    );
    expect(
      SmsMessageClassifier.telebirrAirtimeReceiptReference(normalSms),
    ).toBeNull();
  });
});

import type { ImageSourcePropType } from "react-native";
import { CASH_CONSTANTS } from "./cash_constants";

export const BIRR_CURRENCY_LOGO: ImageSourcePropType = require("@/assets/images/birr-currency-logo.png");

const BANK_LOGO_BY_ID: Record<number, ImageSourcePropType> = {
  1: require("@/assets/images/bankLogos/cbe.png"),
  2: require("@/assets/images/bankLogos/awash.png"),
  3: require("@/assets/images/bankLogos/boa.png"),
  4: require("@/assets/images/bankLogos/dashen.png"),
  5: require("@/assets/images/bankLogos/zemen.png"),
  6: require("@/assets/images/bankLogos/telebirr.png"),
  7: require("@/assets/images/bankLogos/nib.png"),
  8: require("@/assets/images/bankLogos/mpesa.png"),
  9: require("@/assets/images/bankLogos/amhara.png"),
  10: require("@/assets/images/bankLogos/ahadu.png"),
  11: require("@/assets/images/bankLogos/addis.png"),
  12: require("@/assets/images/bankLogos/berhan.png"),
  13: require("@/assets/images/bankLogos/bunna.png"),
  14: require("@/assets/images/bankLogos/coop.png"),
  15: require("@/assets/images/bankLogos/enat.png"),
  16: require("@/assets/images/bankLogos/gadaa.png"),
  17: require("@/assets/images/bankLogos/global.png"),
  18: require("@/assets/images/bankLogos/goh.png"),
  19: require("@/assets/images/bankLogos/hibret.png"),
  20: require("@/assets/images/bankLogos/hijra.png"),
  21: require("@/assets/images/bankLogos/lion.png"),
  22: require("@/assets/images/bankLogos/mpesa.png"),
  24: require("@/assets/images/bankLogos/oromia.png"),
  25: require("@/assets/images/bankLogos/rammis.png"),
  26: require("@/assets/images/bankLogos/rays.png"),
  27: require("@/assets/images/bankLogos/sidama.png"),
  28: require("@/assets/images/bankLogos/siinqee.png"),
  29: require("@/assets/images/bankLogos/siket.png"),
  30: require("@/assets/images/bankLogos/tsedey.png"),
  31: require("@/assets/images/bankLogos/tsehay.png"),
  32: require("@/assets/images/bankLogos/vision.png"),
  33: require("@/assets/images/bankLogos/wegagen.png"),
  34: require("@/assets/images/bankLogos/zamzam.png"),
  36: require("@/assets/images/bankLogos/apollo.png"),
  37: require("@/assets/images/bankLogos/cbe_birr.png"),
  [CASH_CONSTANTS.BANK_ID]: require("@/assets/images/bankLogos/cash.png"),
};

export function getBankLogoSource(
  bankId: number | null | undefined,
): ImageSourcePropType | null {
  if (bankId == null) return null;
  return BANK_LOGO_BY_ID[bankId] ?? null;
}

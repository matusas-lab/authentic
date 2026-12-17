const jestPreset = require("jest-expo/jest-preset");

module.exports = {
  preset: "jest-expo",
  transform: {
    ...jestPreset.transform,
    "\\.mjs$": jestPreset.transform["\\.[jt]sx?$"],
  },
  moduleNameMapper: {
    "^@/assets/(.*)$": "<rootDir>/assets/$1",
    "^@/(.*)$": "<rootDir>/src/$1",
    "^react-native-mmkv$": "<rootDir>/src/repositories/__mocks__/react-native-mmkv.ts",
    "^expo-sms-listener$": "<rootDir>/src/services/__mocks__/expo-sms-listener.ts",
    "^expo-notifications$": "<rootDir>/src/services/__mocks__/expo-notifications.ts",
  },
  transformIgnorePatterns: [
    "node_modules/(?!((jest-)?react-native|@react-native(-community)?)|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@sentry/react-native|native-base|react-native-svg|tamagui|@tamagui/.*|standard-navigation)",
  ],
};

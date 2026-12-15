import firebaseRulesPlugin from "@firebase/eslint-plugin-security-rules";

export default [
  {
    ignores: ["dist/**/*", "video-editor-invoicing-dashboard/dist/**/*", "node_modules/**/*"],
  },
  firebaseRulesPlugin.configs["flat/recommended"],
];

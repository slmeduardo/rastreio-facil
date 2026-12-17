export default {
  extends: ["@commitlint/config-conventional"],
  // The body may hold long lines (links, tables); the subject keeps the default rules.
  rules: { "body-max-line-length": [0], "footer-max-line-length": [0] },
};

import ts from "typescript-eslint";
export default [
  { ignores: ["**/dist/**", "coverage/**", ".vscode-test/**", ".tmp/**"] },
  ...ts.configs.recommended,
  {
    files: ["**/*.cjs"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
];

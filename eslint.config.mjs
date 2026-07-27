import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = [
  ...nextVitals,
  ...nextTs,
  {
    ignores: [
      ".next/**",
      ".local/**",
      "node_modules/**",
      "coverage/**",
      "next-env.d.ts",
      "public/media/**",
    ],
  },
];

export default eslintConfig;

import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

// ESLint's cache (which `next build` turns on) can only store a parser that
// names itself through `meta`. Next's bundled parser doesn't, which made every
// build print "Cannot serialize key 'parse' in parser". Give it a name.
const named = (config) => {
  const parser = config.languageOptions?.parser;
  if (!parser || parser.meta?.name) return config;
  return {
    ...config,
    languageOptions: { ...config.languageOptions, parser: { ...parser, meta: { name: "next-babel-parser", version: "15" } } },
  };
};

const eslintConfig = [...compat.extends("next/core-web-vitals").map(named)];

export default eslintConfig;

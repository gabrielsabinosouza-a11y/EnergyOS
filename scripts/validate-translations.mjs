#!/usr/bin/env node
/**
 * Validates that all language translation files have the same keys.
 * Fails the build if any language is missing a translation key.
 */

import fs from 'fs';
import path from 'path';

const messagesDir = path.join(process.cwd(), 'src', 'messages');
const languages = ['pt-BR', 'es', 'en'];

function getAllKeys(obj, prefix = '') {
  const keys = [];
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      keys.push(...getAllKeys(value, fullKey));
    } else {
      keys.push(fullKey);
    }
  }
  return keys;
}

function validateTranslations() {
  const translations = {};
  const allKeys = {};

  // Load all translation files
  for (const lang of languages) {
    const filePath = path.join(messagesDir, `${lang}.json`);
    if (!fs.existsSync(filePath)) {
      console.error(`❌ Missing translation file: ${filePath}`);
      process.exit(1);
    }

    const content = fs.readFileSync(filePath, 'utf-8');
    try {
      translations[lang] = JSON.parse(content);
      allKeys[lang] = getAllKeys(translations[lang]);
    } catch (error) {
      console.error(`❌ Invalid JSON in ${filePath}:`, error.message);
      process.exit(1);
    }
  }

  // Get the reference language (pt-BR)
  const referenceKeys = new Set(allKeys['pt-BR']);

  // Check each language
  let hasErrors = false;
  for (const lang of languages) {
    if (lang === 'pt-BR') continue;

    const langKeys = new Set(allKeys[lang]);

    // Check for missing keys
    const missing = Array.from(referenceKeys).filter(key => !langKeys.has(key));
    if (missing.length > 0) {
      console.error(`❌ ${lang} is missing keys:`);
      missing.forEach(key => console.error(`   - ${key}`));
      hasErrors = true;
    }

    // Check for extra keys
    const extra = Array.from(langKeys).filter(key => !referenceKeys.has(key));
    if (extra.length > 0) {
      console.error(`❌ ${lang} has extra keys:`);
      extra.forEach(key => console.error(`   - ${key}`));
      hasErrors = true;
    }
  }

  if (hasErrors) {
    console.error('\n❌ Translation validation failed');
    process.exit(1);
  }

  console.log(`✅ All ${languages.length} languages have matching keys (${referenceKeys.size} keys total)`);
}

validateTranslations();

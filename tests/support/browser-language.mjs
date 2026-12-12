// The page picks its language from the browser's when nothing is saved (src/client/i18n/index.ts). Node
// 21 and later have a `navigator` whose language follows the machine's locale, which would make the
// tests' language depend on where they run. Every test starts from a Chinese browser instead; a test of
// the choice itself passes its own language to `readLanguage`.
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { language: 'zh-CN', languages: ['zh-CN'] } });

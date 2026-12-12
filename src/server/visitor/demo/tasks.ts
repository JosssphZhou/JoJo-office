// The demo's tasks: thirty for each project floor and fifteen for the lobby, each with a title in both
// languages short enough for the tag over an employee's head (about 11 Chinese characters, or 20
// Latin letters; see client/features/staffcard/logic.ts). A floor draws from its own list without
// putting any back until the list is used up (demo/director.ts), so an hour never shows a task twice.
import { words, type Words } from '../lang.js';
import { LOBBY_ID } from './cast.js';

/** Work that ends in a pull request, and work that ends in a handoff only (the lobby's plans and reviews). */
export type TaskKind = 'fix' | 'feat' | 'perf' | 'refactor' | 'test' | 'docs' | 'plan' | 'review' | 'triage' | 'write';

export interface TaskDef {
  kind: TaskKind;
  /** Its branch is `kind/slug`. */
  slug: string;
  title: Words;
  /** The folder its files are in: `src/<area>/…`, or `plans/…` in the lobby. */
  area: string;
}

/** Whether the task's work is code, which opens a pull request and merges. */
export const hasPr = (t: TaskDef): boolean => !['plan', 'review', 'triage', 'write'].includes(t.kind);

/** The branch a task's work is on. */
export const branchOf = (t: TaskDef): string => `${t.kind}/${t.slug}`;

type Row = [kind: TaskKind, slug: string, zh: string, en: string, area: string];
const tasks = (rows: Row[]): TaskDef[] => rows.map(([kind, slug, zh, en, area]) => ({ kind, slug, title: words(zh, en), area }));

const NOTES = tasks([
  ['fix', 'search-highlight', '修复搜索高亮错位', 'Fix search highlight', 'search'],
  ['feat', 'export-pdf', '新增导出 PDF', 'Add PDF export', 'export'],
  ['fix', 'paste-images', '修复粘贴图片丢失', 'Fix pasted images', 'editor'],
  ['perf', 'long-note-scroll', '优化长笔记滚动', 'Speed up long notes', 'editor'],
  ['feat', 'tag-filter', '新增标签筛选', 'Add tag filter', 'tags'],
  ['fix', 'sync-conflict', '修复同步冲突提示', 'Fix sync conflicts', 'sync'],
  ['feat', 'daily-note', '新增每日笔记', 'Add daily notes', 'notes'],
  ['fix', 'table-undo', '修复表格撤销', 'Fix table undo', 'editor'],
  ['feat', 'backlinks', '新增反向链接', 'Add backlinks', 'links'],
  ['refactor', 'editor-state', '重构编辑器状态', 'Tidy editor state', 'editor'],
  ['fix', 'ime-cursor', '修复输入法光标', 'Fix IME cursor jump', 'editor'],
  ['feat', 'quick-switcher', '新增快速切换', 'Add quick switcher', 'workspace'],
  ['test', 'sync-e2e', '补同步端到端测试', 'Add sync e2e tests', 'sync'],
  ['fix', 'dark-code-block', '修复暗色代码块', 'Fix dark code blocks', 'theme'],
  ['feat', 'word-count', '新增字数统计', 'Add word count', 'editor'],
  ['perf', 'startup-index', '优化启动索引', 'Faster startup index', 'search'],
  ['fix', 'link-preview', '修复链接预览', 'Fix link previews', 'links'],
  ['feat', 'note-templates', '新增笔记模板', 'Add note templates', 'notes'],
  ['fix', 'trash-restore', '修复回收站恢复', 'Fix trash restore', 'notes'],
  ['feat', 'focus-mode', '新增专注模式', 'Add focus mode', 'workspace'],
  ['docs', 'shortcut-docs', '更新快捷键文档', 'Update shortcut docs', 'docs'],
  ['fix', 'offline-save', '修复离线保存', 'Fix offline saving', 'sync'],
  ['feat', 'share-link', '新增分享链接', 'Add share links', 'share'],
  ['perf', 'image-thumbs', '优化图片缩略图', 'Faster image thumbs', 'media'],
  ['fix', 'tab-restore', '修复标签页恢复', 'Fix tab restore', 'workspace'],
  ['feat', 'math-blocks', '新增公式块', 'Add math blocks', 'editor'],
  ['fix', 'emoji-search', '修复表情搜索', 'Fix emoji search', 'search'],
  ['feat', 'pinned-notes', '新增笔记置顶', 'Add pinned notes', 'notes'],
  ['perf', 'sync-batch', '优化同步批量上传', 'Batch sync uploads', 'sync'],
  ['fix', 'print-margins', '修复打印页边距', 'Fix print margins', 'export'],
]);

const SHOP = tasks([
  ['fix', 'cart-total', '修复购物车合计', 'Fix cart total', 'cart'],
  ['feat', 'coupon-stack', '新增优惠券叠加', 'Stack coupons', 'coupons'],
  ['fix', 'address-check', '修复地址校验', 'Fix address checks', 'checkout'],
  ['perf', 'lazy-images', '优化商品图加载', 'Lazy-load images', 'product'],
  ['feat', 'wishlist', '新增心愿单', 'Add wishlist', 'account'],
  ['fix', 'stock-race', '修复库存超卖', 'Fix oversold stock', 'inventory'],
  ['feat', 'order-tracking', '新增物流跟踪', 'Add order tracking', 'orders'],
  ['fix', 'price-rounding', '修复价格舍入', 'Fix price rounding', 'pricing'],
  ['feat', 'product-reviews', '新增商品评价', 'Add product reviews', 'product'],
  ['refactor', 'payment-adapter', '重构支付适配层', 'Tidy payment adapter', 'payment'],
  ['fix', 'mobile-menu', '修复手机端菜单', 'Fix mobile menu', 'layout'],
  ['feat', 'gift-wrap', '新增礼品包装', 'Add gift wrap', 'checkout'],
  ['test', 'checkout-e2e', '补结算端到端测试', 'Add checkout tests', 'checkout'],
  ['fix', 'typo-search', '修复搜索容错', 'Fix typo search', 'search'],
  ['feat', 'recently-viewed', '新增最近浏览', 'Add recently viewed', 'product'],
  ['perf', 'category-cache', '优化分类页缓存', 'Cache category pages', 'catalog'],
  ['fix', 'refund-email', '修复退款邮件', 'Fix refund emails', 'orders'],
  ['feat', 'size-guide', '新增尺码表', 'Add size guide', 'product'],
  ['fix', 'webhook-retry', '修复支付回调重试', 'Fix webhook retries', 'payment'],
  ['feat', 'bundle-deals', '新增套装优惠', 'Add bundle deals', 'pricing'],
  ['docs', 'returns-doc', '更新退货说明', 'Update returns doc', 'docs'],
  ['fix', 'regional-tax', '修复地区税率', 'Fix regional tax', 'pricing'],
  ['feat', 'restock-alerts', '新增到货提醒', 'Add restock alerts', 'inventory'],
  ['perf', 'checkout-bundle', '优化结算页体积', 'Slim checkout bundle', 'checkout'],
  ['fix', 'cart-merge', '修复登录后合并购物车', 'Fix cart merge', 'cart'],
  ['feat', 'store-credit', '新增余额支付', 'Add store credit', 'payment'],
  ['fix', 'image-zoom', '修复商品图放大', 'Fix image zoom', 'product'],
  ['feat', 'order-notes', '新增订单备注', 'Add order notes', 'orders'],
  ['perf', 'search-index', '优化搜索索引', 'Faster search index', 'search'],
  ['fix', 'coupon-expiry', '修复优惠券过期', 'Fix coupon expiry', 'coupons'],
]);

const API = tasks([
  ['fix', 'token-refresh', '修复令牌刷新', 'Fix token refresh', 'auth'],
  ['feat', 'rate-limit', '新增接口限流', 'Add rate limiting', 'middleware'],
  ['fix', 'page-cursor', '修复分页游标', 'Fix page cursors', 'routes'],
  ['perf', 'list-queries', '优化列表查询', 'Fix N+1 queries', 'db'],
  ['feat', 'audit-log', '新增审计日志', 'Add audit log', 'audit'],
  ['fix', 'report-timezone', '修复报表时区', 'Fix report timezone', 'reports'],
  ['feat', 'webhook-signing', '新增回调签名', 'Sign webhooks', 'webhooks'],
  ['fix', 'upload-timeout', '修复上传超时', 'Fix upload timeouts', 'uploads'],
  ['feat', 'api-keys', '新增接口密钥', 'Add API keys', 'auth'],
  ['refactor', 'error-codes', '统一错误码', 'Unify error codes', 'errors'],
  ['fix', 'cache-stampede', '修复缓存击穿', 'Fix cache stampede', 'cache'],
  ['feat', 'bulk-import', '新增批量导入', 'Add bulk import', 'imports'],
  ['test', 'auth-contract', '补鉴权契约测试', 'Add auth tests', 'auth'],
  ['fix', 'soft-delete', '修复软删除泄漏', 'Fix soft-delete leak', 'db'],
  ['feat', 'health-checks', '新增健康检查', 'Add health checks', 'routes'],
  ['perf', 'json-streaming', '优化大响应流式', 'Stream big responses', 'routes'],
  ['fix', 'retry-safety', '修复重试幂等', 'Make retries safe', 'middleware'],
  ['feat', 'search-filters', '新增搜索筛选', 'Add search filters', 'search'],
  ['fix', 'migration-lock', '修复迁移锁表', 'Fix migration locks', 'db'],
  ['feat', 'csv-export', '新增导出 CSV', 'Add CSV export', 'reports'],
  ['docs', 'api-docs', '更新接口文档', 'Update API docs', 'docs'],
  ['fix', 'cors-preflight', '修复跨域预检', 'Fix CORS preflight', 'middleware'],
  ['feat', 'usage-metrics', '新增用量统计', 'Add usage metrics', 'metrics'],
  ['perf', 'connection-pool', '优化连接池', 'Tune connection pool', 'db'],
  ['fix', 'null-sorting', '修复空值排序', 'Fix null sorting', 'db'],
  ['feat', 'request-ids', '新增请求编号', 'Add request IDs', 'middleware'],
  ['fix', 'webhook-order', '修复回调乱序', 'Fix webhook order', 'webhooks'],
  ['feat', 'field-masks', '新增字段筛选', 'Add field masks', 'routes'],
  ['perf', 'gzip-json', '优化响应压缩', 'Compress responses', 'middleware'],
  ['fix', 'session-expiry', '修复会话过期', 'Fix session expiry', 'auth'],
]);

const LOBBY = tasks([
  ['plan', 'today', '排今天三件事', "Plan today's top 3", 'plans'],
  ['review', 'search-pr', '审查笔记搜索改动', 'Review search PR', 'reviews'],
  ['plan', 'release-list', '整理发布清单', 'Prep release list', 'plans'],
  ['review', 'checkout-pr', '审查结算改动', 'Review checkout PR', 'reviews'],
  ['plan', 'weekly-recap', '汇总本周交付', 'Weekly handoff recap', 'plans'],
  ['triage', 'feedback', '分拣新反馈', 'Triage new feedback', 'triage'],
  ['plan', 'roadmap', '更新路线图', 'Update roadmap', 'plans'],
  ['review', 'rate-limit-pr', '审查限流改动', 'Review rate-limit PR', 'reviews'],
  ['plan', 'split-import', '拆分导入任务', 'Split import tasks', 'plans'],
  ['write', 'changelog', '写更新日志', 'Write changelog', 'notes'],
  ['plan', 'outage-review', '复盘上周故障', 'Review last outage', 'plans'],
  ['triage', 'flaky-tests', '排查不稳定测试', 'Chase flaky tests', 'triage'],
  ['plan', 'onboarding', '整理新人上手清单', 'Onboarding checklist', 'plans'],
  ['review', 'docs-pr', '审查文档改动', 'Review docs PR', 'reviews'],
  ['plan', 'usage-check', '核对本月用量', 'Check monthly usage', 'plans'],
]);

export const TASKS: Readonly<Record<string, readonly TaskDef[]>> = {
  [LOBBY_ID]: LOBBY,
  'herdr-project-aurora-notes': NOTES,
  'herdr-project-sample-shop': SHOP,
  'herdr-project-trail-api': API,
};

/** What an employee stops to ask, with what the boss answers. */
export interface Question {
  ask: Words;
  reply: Words;
}

const q = (askZh: string, askEn: string, replyZh: string, replyEn: string): Question => ({ ask: words(askZh, askEn), reply: words(replyZh, replyEn) });

export const QUESTIONS: readonly Question[] = [
  q('有两种做法：改动小但留一处特例，或者顺手整理旧逻辑。选哪种？', 'Two options: a small patch that keeps one special case, or tidy the old logic too. Which one?', '先用改动小的，整理另开任务', 'Small patch now, tidy up in a separate task'),
  q('这个改动会影响已有数据，需要写迁移脚本。可以直接写吗？', 'This touches existing data and needs a migration. OK to write one?', '可以，先在测试库上跑一遍', 'Yes, run it on the test database first'),
  q('有一条依赖外网的用例一直不稳定，要不要先跳过它？', 'One test depends on the network and keeps flaking. Skip it for now?', '先跳过，再登记一个任务', 'Skip it and file a task for it'),
  q('设计稿没有说明空状态，我沿用列表页的空状态，可以吗？', "The design doesn't cover the empty state. Shall I reuse the list page's?", '可以，沿用列表页的', "Yes, reuse the list page's"),
  q('需要新增一个依赖（约 12 KB）。可以加，还是自己写？', 'This needs a new dependency (about 12 KB). Add it, or write it by hand?', '体积不大，可以加', "It's small, add it"),
  q('返回字段要改名。旧字段保留一个版本再删，可以吗？', 'A response field needs renaming. Keep the old one for one more version?', '可以，保留一个版本', 'Yes, keep it for one version'),
  q('这句提示有两种写法，用短的还是带原因的？', 'Two ways to word this message: the short one, or the one with the reason?', '用带原因的那句', 'Use the one with the reason'),
  q('改完后要不要补一条回归测试？', 'Should I add a regression test with this change?', '要，补一条', 'Yes, add one'),
  q('相邻模块有同样的问题。一起修，还是只修任务里的？', 'The module next door has the same problem. Fix both, or only this one?', '只修任务里的，另一处登记', 'Only this one, log the other'),
  q('验证这一步需要测试账号，可以用沙盒账号吗？', 'Verifying this needs a test account. May I use the sandbox one?', '可以，用沙盒账号', 'Yes, use the sandbox account'),
  q('这里的超时时间用 10 秒还是 30 秒？', 'What timeout fits here, 10 seconds or 30?', '先用 10 秒', 'Start with 10 seconds'),
  q('导出格式要和旧版本保持兼容吗？', 'Should the export stay compatible with the old format?', '要兼容', 'Yes, keep it compatible'),
  q('这个开关默认开还是默认关？', 'Should this setting be on or off by default?', '默认关，稳定后再开', 'Off by default until it is stable'),
  q('日志里要不要记录请求内容？可能包含个人信息', 'Should the log include request bodies? They may hold personal data', '不记录内容，只记录编号', 'No bodies, log the request ID only'),
  q('两个任务改到了同一个文件。我先等对方合并，还是现在处理冲突？', 'Another task edits the same file. Wait for it to merge, or resolve the conflict now?', '等对方合并后再变基', 'Wait for it to merge, then rebase'),
  q('验收里的截图要中英文各一张吗？', 'Does the acceptance need a screenshot in each language?', '各一张', 'Yes, one in each'),
];

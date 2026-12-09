import type { Lang, Level } from "./queue";

export const LANG_LABEL: Record<Lang, string> = { en: "English", ja: "日本語", zh: "中文" };

const en = {
  title: "Snow Coach",
  placeholder: "What are you working on, and what's going wrong?",
  ask: "Ask",
  online: "Online",
  offline: "Offline",
  syncing: "Syncing…",
  queued: (n: number) => `${n} queued`,
  waiting: "Queued. It will send when you have signal.",
  offlineTip: "Offline tip while you wait",
  failed: "Couldn't send",
  retry: "Retry",
  lowBandwidth: "Low-bandwidth mode",
  lowBandwidthHint: "Short, text-only replies",
  level: "Level",
  levels: { unknown: "Not sure", beginner: "Beginner", intermediate: "Intermediate", advanced: "Advanced" } as Record<Level, string>,
  drills: "Drill library (works offline)",
  you: "You",
  coach: "Coach",
  empty: "Ask a question. With no signal you still get the drills below.",
  clear: "Clear chat",
  disclaimer: "Not a replacement for an instructor. Respect closed runs and ski patrol.",
};
type Strings = typeof en;

const ja: Strings = {
  title: "スノーコーチ",
  placeholder: "何を練習していて、何がうまくいきませんか？",
  ask: "送信",
  online: "オンライン",
  offline: "オフライン",
  syncing: "同期中…",
  queued: (n) => `${n}件待機中`,
  waiting: "待機中です。電波が入ったら送信します。",
  offlineTip: "待っている間のオフラインのヒント",
  failed: "送信できませんでした",
  retry: "再試行",
  lowBandwidth: "低速回線モード",
  lowBandwidthHint: "短いテキストのみの返信",
  level: "レベル",
  levels: { unknown: "わからない", beginner: "初心者", intermediate: "中級", advanced: "上級" },
  drills: "ドリル集（オフラインOK）",
  you: "あなた",
  coach: "コーチ",
  empty: "質問してみましょう。電波がなくても下のドリルを使えます。",
  clear: "履歴を消去",
  disclaimer: "インストラクターの代わりにはなりません。閉鎖コースとパトロールの指示を守ってください。",
};

const zh: Strings = {
  title: "雪地教练",
  placeholder: "你在练什么？遇到了什么问题？",
  ask: "发送",
  online: "在线",
  offline: "离线",
  syncing: "同步中…",
  queued: (n) => `${n} 条待发送`,
  waiting: "已排队，有信号时会自动发送。",
  offlineTip: "等待期间的离线提示",
  failed: "发送失败",
  retry: "重试",
  lowBandwidth: "低带宽模式",
  lowBandwidthHint: "简短的纯文字回复",
  level: "水平",
  levels: { unknown: "不确定", beginner: "初学者", intermediate: "中级", advanced: "高级" },
  drills: "练习库（离线可用）",
  you: "你",
  coach: "教练",
  empty: "提个问题吧。没有信号时也可以使用下方的练习。",
  clear: "清除记录",
  disclaimer: "不能替代教练。请遵守封闭雪道和滑雪巡逻队的指示。",
};

export const T: Record<Lang, Strings> = { en, ja, zh };

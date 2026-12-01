/**
 * 题库生成器 v2。
 *
 * 玩法：屏幕上给一段「按错误编码读出来的乱码」，下面 4 个按钮各自是
 * 「按某种编码读取的预览」。玩家要选出能读成正常中文的那个。
 *
 * 这样比「盲猜编码」公平得多——玩家是在比较结果，而不是背编码知识。
 * 所有预览都是真解码，不是编的。
 */

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import iconv from 'iconv-lite';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

const ENCS = [
  { id: 'utf-8', label: 'UTF-8' },
  { id: 'gbk', label: 'GBK' },
  { id: 'big5', label: 'Big5' },
  { id: 'shift_jis', label: 'Shift-JIS' },
];

const SIMPLIFIED = [
  '订单已生成，请及时处理',
  '客户资料导入完成共三百二十条',
  '系统维护通知：今晚十点开始',
  '库存不足，请尽快补货',
  '本月销售额同比增长百分之十二',
  '数据库连接超时，请检查网络',
  '这个需求今天能上线吗',
  '测试环境已经部署完成',
  '请把周报发到我的邮箱',
  '服务器磁盘使用率超过百分之八十',
  '合同已归档，编号二零二六幺幺三零',
  '客户反馈登录页面打不开',
  '接口返回的数据格式不对',
  '明天上午十点开评审会',
  '缓存命中率偏低需要优化',
  '采购申请已经通过审批',
  '会议室预定成功请准时参加',
  '发票已开出请注意查收',
];

const TRADITIONAL = [
  '客戶資料匯入完成，共計三百二十筆',
  '請確認發票號碼與統一編號是否正確',
  '系統維護通知，今晚十點開始',
  '這個功能什麼時候可以上線',
  '訂單已經成立，請盡快處理',
  '資料庫連線逾時，請檢查網路',
  '測試環境已經部署完成',
  '報表產出中，請稍候',
  '採購申請已經通過審批',
  '請將週報寄到我的信箱',
];

const JAPANESE = [
  'ご注文ありがとうございます',
  '本日の会議は中止になりました',
  '請求書を添付いたしますのでご確認ください',
  'システムメンテナンスのお知らせ',
  'データの取り込みが完了しました',
  '納期は来週の金曜日です',
  'パスワードを再設定してください',
  '会議室の予約が完了しました',
];

/** 去掉控制字符、压缩空白，并截断到可视长度。 */
function preview(text, limit = 16) {
  const clean = text
    .replace(/[\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return [...clean].slice(0, limit).join('');
}

/**
 * 生成一道题。
 * @param {string} text - 原文。
 * @param {string} encoding - 原文的真实编码（iconv 名称）。
 * @returns {object|null} 题目，或 null（该文本无法用此编码表示）
 */
function buildCase(text, encoding) {
  let bytes;
  try {
    bytes = iconv.encode(text, encoding);
  } catch {
    return null;
  }
  // 只有往返一致才是一道有效题（避免编码表差异造成的歧义题）
  let roundTrip;
  try {
    roundTrip = new TextDecoder(encoding === 'utf8' ? 'utf-8' : encoding).decode(bytes);
  } catch {
    return null;
  }
  if (roundTrip !== text) return null;

  const answer = encoding === 'utf8' ? 'utf-8' : encoding;

  // 展示用乱码必须**不在**选项池里：否则病历文本会和某个选项预览一模一样，
  // 玩家会误以为「病历是用 GBK 解出来的，所以答案是 GBK」，逻辑反了。
  // 用 CP1252 还能得到 `æˆ‘ä»¬` 这种最经典的乱码形态。
  const display = 'windows-1252';
  let garbled;
  try {
    garbled = new TextDecoder(display).decode(bytes);
  } catch {
    return null;
  }

  const options = ENCS.map((enc) => {
    let decoded;
    try {
      decoded = new TextDecoder(enc.id).decode(bytes);
    } catch {
      decoded = '';
    }
    return {
      enc: enc.id,
      label: enc.label,
      preview: preview(decoded),
      correct: enc.id === answer,
    };
  });

  // 至少要有两个不同预览，否则这题没意义
  const distinct = new Set(options.map((o) => o.preview));
  if (distinct.size < 3) return null;

  return {
    b: bytes.toString('base64'),
    answer,
    garbled: preview(garbled, 22),
    options,
    source: text,
  };
}

const items = [];
for (const text of SIMPLIFIED) {
  const item = buildCase(text, 'gbk');
  if (item) items.push(item);
}
for (const text of TRADITIONAL) {
  const item = buildCase(text, 'big5');
  if (item) items.push(item);
}
for (const text of JAPANESE) {
  const item = buildCase(text, 'shift_jis');
  if (item) items.push(item);
}
for (const text of SIMPLIFIED) {
  const item = buildCase(text, 'utf8');
  if (item) items.push(item);
}

const byAnswer = items.reduce((acc, item) => {
  acc[item.answer] = (acc[item.answer] ?? 0) + 1;
  return acc;
}, {});

const data = { version: 2, builtAt: new Date().toISOString(), items };
writeFileSync(join(ROOT, 'data.json'), `${JSON.stringify(data)}\n`, 'utf8');
writeFileSync(join(ROOT, 'data.js'), `window.ER_DATA=${JSON.stringify(data)};\n`, 'utf8');

process.stdout.write(`题目 ${items.length} 道；分布 ${JSON.stringify(byAnswer)}\n`);
const sample = items[items.length - 1];
process.stdout.write(`示例：正确答案 ${sample.answer}\n`);
process.stdout.write(`  乱码: ${sample.garbled}\n`);
for (const o of sample.options) {
  process.stdout.write(`  ${o.correct ? '✔' : ' '} ${o.label.padEnd(10)} ${o.preview}\n`);
}

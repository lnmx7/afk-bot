require('./env'); // يقرأ .env
const { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder, Options } = require('discord.js');

/* تقليل استهلاك الذاكرة: ما نخزّن إلا اللي يحتاجه البوت فعلاً */
const LEAN = {
  makeCache: Options.cacheWithLimits({ MessageManager: 0, GuildEmojiManager: 0, GuildStickerManager: 0, StageInstanceManager: 0, GuildScheduledEventManager: 0, GuildInviteManager: 0, GuildBanManager: 0, PresenceManager: 0, ReactionManager: 0, ReactionUserManager: 0, GuildMemberManager: { maxSize: 100, keepOverLimit: m => m.id === m.client.user?.id } }),
  sweepers: { users: { interval: 3600, filter: () => u => u.id !== u.client.user?.id } },
};

const fs = require('fs');

/* حفظ مؤجّل وآمن: يجمّع الكتابات (مرة كل 3 ثواني كحد أقصى) بدل إعادة كتابة الملف كاملاً مع كل حدث، ويحفظ فوراً عند الإغلاق */
const saveLater = (() => {
  const timers = new Map(), pend = new Map();
  const flush = f => { const g = pend.get(f); if (!g) return; pend.delete(f); try { fs.writeFileSync(f + '.tmp', JSON.stringify(g())); fs.renameSync(f + '.tmp', f); } catch (e) { console.error('save failed:', e.message); } };
  process.on('exit', () => { for (const f of [...pend.keys()]) flush(f); });
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(0));
  return (f, get, ms = 3000) => { pend.set(f, get); if (!timers.has(f)) timers.set(f, setTimeout(() => { timers.delete(f); flush(f); }, ms).unref()); };
})();

const DB = 'afk.json';
const db = fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB, 'utf8')) : {};
const save = () => saveLater(DB, () => db);
/* المنشن يوصل للبوت بدون Message Content Intent، فما نحتاج Intents خاصة */
const client = new Client({ ...LEAN, intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages] });
const NM = { parse: [], repliedUser: false };

const cmds = [
  new SlashCommandBuilder().setName('afk').setDescription('فعّل وضع AFK (بعيد عن الكيبورد)')
    .addStringOption(o => o.setName('reason').setDescription('السبب').setMaxLength(100)),
];

const ago = ms => { const m = Math.floor(ms / 60000); return m < 1 ? 'أقل من دقيقة' : m < 60 ? `${m} دقيقة` : m < 1440 ? `${Math.floor(m / 60)} ساعة` : `${Math.floor(m / 1440)} يوم`; };
const clean = s => s.replace(/@/g, '@​').replace(/https?:\/\//gi, '');

client.on('interactionCreate', async i => {
  if (!i.isChatInputCommand() || i.commandName !== 'afk') return;
  db[i.user.id] = { reason: clean(i.options.getString('reason') || 'بدون سبب'), since: Date.now() }; save();
  i.reply({ content: `😴 تم تفعيل AFK: **${db[i.user.id].reason}**\nراح ينشال لما ترسل أي رسالة.`, allowedMentions: NM });
});

client.on('messageCreate', async m => {
  if (m.author.bot || !m.guild) return;
  const me = db[m.author.id];
  if (me) {
    delete db[m.author.id]; save();
    m.reply({ content: `👋 أهلاً بعودتك ${m.author}! كنت AFK لمدة **${ago(Date.now() - me.since)}**`, allowedMentions: NM })
      .then(r => setTimeout(() => r.delete().catch(() => {}), 8000)).catch(() => {});
  }
  const hits = [...m.mentions.users.values()].filter(u => db[u.id] && u.id !== m.author.id).slice(0, 5);
  if (hits.length) m.reply({ content: hits.map(u => `💤 **${u.username}** غير موجود الحين: ${db[u.id].reason} • من ${ago(Date.now() - db[u.id].since)}`).join('\n'), allowedMentions: NM }).catch(() => {});
});

client.once('ready', async () => {
  await new REST().setToken(process.env.DISCORD_TOKEN).put(Routes.applicationCommands(client.user.id), { body: cmds.map(c => c.toJSON()) });
  console.log('Ready:', client.user.tag);
});
client.login(process.env.DISCORD_TOKEN);

import {
  ChannelType,
  Client,
  OverwriteType,
  PermissionFlagsBits as P,
  type Guild,
  type GuildBasedChannel,
  type GuildMember,
  type TextChannel,
  type VoiceChannel,
} from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkVisibility } from './commandAccess.js';

// Real discord.js structures filled from API-shaped data, with no connection, so these tests
// exercise the library's own permission rules rather than a stand-in for them.
const GUILD = '1';
const MEMBER_ROLE = '2';
const ADMIN_ROLE = '3';
const MUTED_ROLE = '4';
const GENERAL = '10';
const OTHER = '11';
const PRIVATE = '12';
const PUBLIC_THREAD = '20';
const PRIVATE_THREAD = '21';

type Overwrite = { id: string; type: OverwriteType; allow?: bigint; deny?: bigint };

const READ = P.ViewChannel | P.ReadMessageHistory;
const role = (id: string, deny?: bigint, allow?: bigint): Overwrite => ({
  id,
  type: OverwriteType.Role,
  allow,
  deny,
});
const user = (id: string, deny?: bigint, allow?: bigint): Overwrite => ({
  id,
  type: OverwriteType.Member,
  allow,
  deny,
});

function text(id: string, overwrites: Overwrite[] = [], type = ChannelType.GuildText) {
  return {
    id,
    type,
    guild_id: GUILD,
    name: `c${id}`,
    // discord.js recognises a voice channel by this field.
    ...(type === ChannelType.GuildVoice ? { bitrate: 64_000 } : {}),
    permission_overwrites: overwrites.map((o) => ({
      id: o.id,
      type: o.type,
      allow: String(o.allow ?? 0n),
      deny: String(o.deny ?? 0n),
    })),
  };
}

function thread(id: string, type: ChannelType, parent = GENERAL) {
  return { id, type, guild_id: GUILD, parent_id: parent, name: `t${id}`, thread_metadata: {} };
}

let client: Client;

/** discord.js keeps `_add` out of its typings; it is how gateway data becomes cached objects. */
function add<T>(manager: unknown, data: unknown, ...rest: unknown[]): T {
  return (manager as { _add(data: unknown, ...rest: unknown[]): T })._add(data, ...rest);
}

function makeGuild(channels: unknown[], everyone: bigint = READ, member = 0n): Guild {
  const base = { color: 0, hoist: false, managed: false, mentionable: false, position: 0 };
  return add<Guild>(client.guilds, {
    id: GUILD,
    name: 'g',
    owner_id: '999',
    roles: [
      { ...base, id: GUILD, name: '@everyone', permissions: String(everyone) },
      { ...base, id: MEMBER_ROLE, name: 'member', permissions: String(member) },
      { ...base, id: MUTED_ROLE, name: 'muted', permissions: '0' },
      { ...base, id: ADMIN_ROLE, name: 'admin', permissions: String(P.Administrator) },
    ],
    channels,
    members: [],
  });
}

function makeMember(guild: Guild, id: string, roles: string[] = []): GuildMember {
  return add<GuildMember>(guild.members, { user: { id, username: `u${id}` }, roles });
}

function check(guild: Guild, member: GuildMember, hereId: string, channelId: string) {
  const here = guild.channels.cache.get(hereId) as GuildBasedChannel;
  const source = guild.channels.cache.get(channelId);
  const scopeChannelId = source?.isThread() ? (source.parentId ?? channelId) : channelId;
  return checkVisibility({ guild, member, here }, { channelId, scopeChannelId });
}

beforeEach(() => {
  client = new Client({ intents: [] });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await client.destroy();
});

describe('checkVisibility', () => {
  it('shows a quote to the channel it came from, whoever can read it', async () => {
    const guild = makeGuild([text(PRIVATE, [role(GUILD, READ)])]);
    expect(await check(guild, makeMember(guild, '100'), PRIVATE, PRIVATE)).toBe('channel');
  });

  it('shows a quote from an open channel anywhere', async () => {
    const guild = makeGuild([text(GENERAL), text(OTHER)]);
    expect(await check(guild, makeMember(guild, '100'), GENERAL, OTHER)).toBe('channel');
  });

  it('hides a quote from a channel the caller cannot read', async () => {
    const guild = makeGuild([text(GENERAL), text(PRIVATE, [role(GUILD, P.ViewChannel)])]);
    expect(await check(guild, makeMember(guild, '100'), GENERAL, PRIVATE)).toBe('hidden');
  });

  it('hides it when the caller can see the channel but not its history', async () => {
    const guild = makeGuild([text(GENERAL), text(OTHER, [role(GUILD, P.ReadMessageHistory)])]);
    expect(await check(guild, makeMember(guild, '100'), GENERAL, OTHER)).toBe('hidden');
  });

  it('limits a private-channel quote to a caller who can read it', async () => {
    const guild = makeGuild([
      text(GENERAL),
      text(PRIVATE, [role(GUILD, READ), role(MEMBER_ROLE, 0n, READ)]),
    ]);
    expect(await check(guild, makeMember(guild, '100', [MEMBER_ROLE]), GENERAL, PRIVATE)).toBe(
      'caller',
    );
    expect(await check(guild, makeMember(guild, '101', [ADMIN_ROLE]), GENERAL, PRIVATE)).toBe(
      'caller',
    );
  });

  it('shows a quote publicly between channels open to the same role', async () => {
    const gated = [role(GUILD, READ), role(MEMBER_ROLE, 0n, READ)];
    const guild = makeGuild([text(GENERAL, gated), text(OTHER, gated)]);
    expect(await check(guild, makeMember(guild, '100', [MEMBER_ROLE]), GENERAL, OTHER)).toBe(
      'channel',
    );
  });

  it('accounts for people added to or blocked from a channel individually', async () => {
    const gated = [role(GUILD, READ), role(MEMBER_ROLE, 0n, READ)];
    const guild = makeGuild([
      text(GENERAL, gated),
      text(OTHER, [...gated, user('200', 0n, READ)]),
      text(PRIVATE, [...gated, user('201', READ)]),
    ]);
    const caller = makeMember(guild, '100', [MEMBER_ROLE]);
    // 200 was let into OTHER by name and cannot read GENERAL.
    expect(await check(guild, caller, OTHER, GENERAL)).toBe('caller');
    // 201 was shut out of PRIVATE by name but can read GENERAL.
    expect(await check(guild, caller, GENERAL, PRIVATE)).toBe('caller');
  });

  it('accounts for a role that is refused the source but combined with one that sees here', async () => {
    // Someone with both roles sees GENERAL through MEMBER_ROLE and is shut out of OTHER.
    const gated = [role(GUILD, READ), role(MEMBER_ROLE, 0n, READ)];
    const guild = makeGuild([text(GENERAL, gated), text(OTHER, [role(MUTED_ROLE, P.ViewChannel)])]);
    expect(await check(guild, makeMember(guild, '100', [MEMBER_ROLE]), GENERAL, OTHER)).toBe(
      'caller',
    );
  });

  it('allows a refused role when both channels treat everyone the same', async () => {
    const synced = [
      role(GUILD, READ),
      role(MEMBER_ROLE, 0n, READ),
      role(MUTED_ROLE, P.ViewChannel),
    ];
    const guild = makeGuild([text(GENERAL, synced), text(OTHER, synced)]);
    expect(await check(guild, makeMember(guild, '100', [MEMBER_ROLE]), GENERAL, OTHER)).toBe(
      'channel',
    );
  });

  it('never answers "channel" when some member could see here but not read the source', async () => {
    // Seeded, so a failure repeats. Compares the answer with every combination of roles, with and
    // without access given by name, as discord.js computes it for real members.
    let seed = 7;
    const pick = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
    const bits = [0n, 0n, P.ViewChannel, P.ReadMessageHistory, READ, P.Connect, READ | P.Connect];
    const some = () => bits[pick(bits.length)] ?? 0n;
    const combos = [[], [MEMBER_ROLE], [MUTED_ROLE], [MEMBER_ROLE, MUTED_ROLE]];
    const seen = { channel: 0, caller: 0, hidden: 0 };

    for (let run = 0; run < 2000; run++) {
      const overwrites = () =>
        [GUILD, MEMBER_ROLE, MUTED_ROLE, '200']
          .filter(() => pick(2) === 0)
          .map((id) => {
            const deny = some();
            const allow = some() & ~deny;
            return id === '200' ? user(id, deny, allow) : role(id, deny, allow);
          });
      const shared = overwrites();
      const guild = makeGuild(
        [
          text(GENERAL, shared),
          text(
            OTHER,
            pick(3) === 0 ? shared : overwrites(),
            pick(4) === 0 ? ChannelType.GuildVoice : ChannelType.GuildText,
          ),
        ],
        some(),
        some(),
      );
      const here = guild.channels.cache.get(GENERAL) as TextChannel;
      const source = guild.channels.cache.get(OTHER) as TextChannel | VoiceChannel;
      const needed = source.isVoiceBased() ? READ | P.Connect : READ;
      const people = combos.flatMap((roles, i) => [
        makeMember(guild, `30${i}`, roles),
        { named: true, roles },
      ]);
      const answer = await check(guild, makeMember(guild, '100', [MEMBER_ROLE]), GENERAL, OTHER);
      seen[answer] += 1;
      if (answer !== 'channel') continue;
      for (const person of people) {
        // '200' has one set of roles at a time, so build that member when it is checked.
        const member = 'named' in person ? makeMember(guild, '200', person.roles) : person;
        if (!here.permissionsFor(member).has(P.ViewChannel)) continue;
        expect(
          source.permissionsFor(member).has(needed),
          `run ${run}, member ${member.id}, roles ${member.roles.cache.map((r) => r.name).join('+')}`,
        ).toBe(true);
      }
    }
    // Guards against the check passing only because it never says "channel".
    expect(Math.min(...Object.values(seen))).toBeGreaterThan(20);
  });

  it('requires Connect for the text chat of a voice channel', async () => {
    const guild = makeGuild(
      [
        text(GENERAL),
        text(OTHER, [role(GUILD, P.Connect)], ChannelType.GuildVoice),
        text(PRIVATE, [], ChannelType.GuildVoice),
      ],
      READ | P.Connect,
    );
    const caller = makeMember(guild, '100');
    expect(await check(guild, caller, GENERAL, OTHER)).toBe('hidden');
    expect(await check(guild, caller, GENERAL, PRIVATE)).toBe('channel');
  });

  it('treats a public thread like its parent channel', async () => {
    const guild = makeGuild([text(GENERAL), text(PRIVATE, [role(GUILD, READ)])]);
    add(client.channels, thread(PUBLIC_THREAD, ChannelType.PublicThread), guild);
    const caller = makeMember(guild, '100');
    expect(await check(guild, caller, GENERAL, PUBLIC_THREAD)).toBe('channel');
    expect(await check(guild, caller, PUBLIC_THREAD, GENERAL)).toBe('channel');
    expect(await check(guild, caller, PUBLIC_THREAD, PRIVATE)).toBe('hidden');
  });

  it('keeps a private thread from its own parent channel', async () => {
    const guild = makeGuild([text(GENERAL)]);
    add(client.channels, thread(PRIVATE_THREAD, ChannelType.PrivateThread), guild);
    const get = vi.spyOn(client.rest, 'get').mockImplementation((route) => {
      if (route.endsWith('/thread-members/100')) return Promise.resolve({ user_id: '100' });
      return Promise.reject(new Error('Unknown Member'));
    });
    const inThread = makeMember(guild, '100');
    const outsider = makeMember(guild, '101');
    const admin = makeMember(guild, '102', [ADMIN_ROLE]);
    expect(await check(guild, outsider, GENERAL, PRIVATE_THREAD)).toBe('hidden');
    expect(await check(guild, inThread, GENERAL, PRIVATE_THREAD)).toBe('caller');
    expect(await check(guild, admin, GENERAL, PRIVATE_THREAD)).toBe('caller');
    expect(await check(guild, inThread, PRIVATE_THREAD, PRIVATE_THREAD)).toBe('channel');
    expect(get).toHaveBeenCalled();
  });

  it('fetches an uncached thread, and hides the quote when it is gone', async () => {
    const guild = makeGuild([text(GENERAL)]);
    const caller = makeMember(guild, '100');
    const here = guild.channels.cache.get(GENERAL) as GuildBasedChannel;
    const quote = { channelId: PUBLIC_THREAD, scopeChannelId: GENERAL };
    const get = vi.spyOn(client.rest, 'get').mockRejectedValueOnce(new Error('Unknown Channel'));
    expect(await checkVisibility({ guild, member: caller, here }, quote)).toBe('hidden');
    get.mockResolvedValueOnce(thread(PUBLIC_THREAD, ChannelType.PublicThread));
    expect(await checkVisibility({ guild, member: caller, here }, quote)).toBe('channel');
  });

  it('does not look up private-thread membership when only a public answer is useful', async () => {
    const guild = makeGuild([text(GENERAL)]);
    add(client.channels, thread(PRIVATE_THREAD, ChannelType.PrivateThread), guild);
    const get = vi.spyOn(client.rest, 'get');
    const here = guild.channels.cache.get(GENERAL) as GuildBasedChannel;
    const quote = { channelId: PRIVATE_THREAD, scopeChannelId: GENERAL };
    const viewer = { guild, member: makeMember(guild, '100'), here };
    expect(await checkVisibility(viewer, quote, { publicOnly: true })).toBe('hidden');
    expect(get).not.toHaveBeenCalled();
  });

  it('hides a quote whose channel was deleted, without asking Discord', async () => {
    const guild = makeGuild([text(GENERAL)]);
    const get = vi.spyOn(client.rest, 'get');
    expect(await check(guild, makeMember(guild, '100'), GENERAL, '404')).toBe('hidden');
    expect(get).not.toHaveBeenCalled();
  });
});

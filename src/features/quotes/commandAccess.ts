import {
  ChannelType,
  OverwriteType,
  PermissionFlagsBits,
  type Guild,
  type GuildBasedChannel,
  type GuildMember,
  type NonThreadGuildBasedChannel,
  type Role,
} from 'discord.js';
import type { Visibility } from './select.js';
import type { Quote } from './store.js';

/** Who ran the command, and the channel its reply will appear in (null if it can't be resolved). */
export interface Viewer {
  guild: Guild;
  member: GuildMember;
  here: GuildBasedChannel | null;
}

const { ViewChannel, ReadMessageHistory, Connect, ManageThreads } = PermissionFlagsBits;

/** The channel whose permissions apply: a thread has none of its own and uses its parent's. */
function permissionChannel(channel: GuildBasedChannel | null): NonThreadGuildBasedChannel | null {
  if (channel?.isThread()) return channel.parent;
  return channel as NonThreadGuildBasedChannel | null; // isThread() doesn't narrow the other branch
}

/** The permissions needed to read a channel's messages. */
function readBits(channel: NonThreadGuildBasedChannel): bigint[] {
  const bits = [ViewChannel, ReadMessageHistory];
  if (channel.isVoiceBased()) bits.push(Connect);
  return bits;
}

function canRead(channel: NonThreadGuildBasedChannel, who: GuildMember | Role): boolean {
  return channel.permissionsFor(who)?.has(readBits(channel)) ?? false;
}

/**
 * Whether everyone who can see `here` can also read `source`. The bot has no list of the server's
 * members, so this reasons from roles and from access given or refused by name. A wrong "yes" leaks
 * a private quote, so it answers false whenever it can't be sure.
 */
function audienceCanRead(
  here: NonThreadGuildBasedChannel,
  source: NonThreadGuildBasedChannel,
): boolean {
  if (here.id === source.id) return true;
  const { id: everyoneId, roles, client } = source.guild;
  const needed = readBits(source);

  const overwrites = (channel: NonThreadGuildBasedChannel) =>
    channel.permissionOverwrites.cache.filter((o) => o.id !== client.user?.id);
  const onHere = overwrites(here);
  const onSource = overwrites(source);

  // True when the two channels decide visibility identically, as in a synced category.
  const sameView = [...new Set([...onHere.keys(), ...onSource.keys()])].every((id) =>
    (['allow', 'deny'] as const).every(
      (kind) =>
        (onHere.get(id)?.[kind].has(ViewChannel) ?? false) ===
        (onSource.get(id)?.[kind].has(ViewChannel) ?? false),
    ),
  );

  // Members combine roles, and a role refused on the source can shut out someone who sees `here`
  // through another role. Without such a refusal, more roles only ever mean more access, so
  // checking each role alone below also covers every combination.
  const roleRefused = onSource.some(
    (o) =>
      o.type === OverwriteType.Role &&
      o.id !== everyoneId &&
      needed.some((bit) => o.deny.has(bit) && !(bit === ViewChannel && sameView)),
  );
  if (roleRefused) return false;
  const rolesCanRead = roles.cache.every(
    (role) => !here.permissionsFor(role).has(ViewChannel) || canRead(source, role),
  );
  if (!rolesCanRead) return false;

  const openToAll = canRead(source, roles.everyone);
  const letInHere = onHere.filter(
    (o) => o.type === OverwriteType.Member && o.allow.has(ViewChannel),
  );
  const shutOut = onSource.filter((o) => o.type === OverwriteType.Member && o.deny.any(needed));
  return (
    letInHere.every((o) => openToAll || (onSource.get(o.id)?.allow.has(needed) ?? false)) &&
    shutOut.every((o) => onHere.get(o.id)?.deny.has(ViewChannel) ?? false)
  );
}

/**
 * Who may see a quote when the reply goes to `viewer.here`, judged by the channel or thread the
 * quote came from. Anything that can't be confirmed, such as a deleted channel, is hidden.
 * With `publicOnly`, the caller only cares about 'channel', so lookups that can't lead there are
 * skipped and the answer is 'hidden'.
 */
export async function checkVisibility(
  viewer: Viewer,
  quote: Pick<Quote, 'channelId' | 'scopeChannelId'>,
  options: { publicOnly?: boolean } = {},
): Promise<Visibility> {
  const { guild, member, here } = viewer;
  if (here?.id === quote.channelId) return 'channel';

  let source = guild.channels.cache.get(quote.channelId) ?? null;
  // Only an archived thread can exist without being cached; other missing channels are gone.
  if (!source && quote.scopeChannelId !== quote.channelId) {
    source = await guild.channels.fetch(quote.channelId).catch(() => null);
  }
  const sourceBase = permissionChannel(source);
  if (!source || !sourceBase || !canRead(sourceBase, member)) return 'hidden';

  if (source.isThread() && source.type === ChannelType.PrivateThread) {
    if (options.publicOnly) return 'hidden';
    if (sourceBase.permissionsFor(member).has(ManageThreads)) return 'caller';
    // Never from the cache: the bot isn't told when other people leave a thread.
    const joined = await source.members
      .fetch({ member: member.id, force: true })
      .then(() => true)
      .catch(() => false);
    return joined ? 'caller' : 'hidden';
  }

  const hereBase = permissionChannel(here);
  return hereBase && audienceCanRead(hereBase, sourceBase) ? 'channel' : 'caller';
}

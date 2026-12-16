import { MessageFlags } from 'discord.js';
import type { Interaction } from 'discord.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../config.js';
import { openDatabase } from '../db/database.js';
import type { AppContext, Command, Feature } from './feature.js';
import { GENERIC_ERROR, createInteractionHandler } from './router.js';

interface FakeOptions {
  kind: 'chat' | 'autocomplete' | 'other';
  commandName?: string;
  replied?: boolean;
  deferred?: boolean;
  reply?: ReturnType<typeof vi.fn>;
}

function fake(options: FakeOptions) {
  const reply = options.reply ?? vi.fn().mockResolvedValue(undefined);
  const followUp = vi.fn().mockResolvedValue(undefined);
  const editReply = vi.fn().mockResolvedValue(undefined);
  const respond = vi.fn().mockResolvedValue(undefined);
  const interaction = {
    isChatInputCommand: () => options.kind === 'chat',
    isAutocomplete: () => options.kind === 'autocomplete',
    commandName: options.commandName ?? 'ping',
    user: { id: 'u1' },
    replied: options.replied ?? false,
    deferred: options.deferred ?? false,
    reply,
    followUp,
    editReply,
    respond,
  };
  // Hand-built stand-in for a discord.js interaction; only the members the router uses exist.
  return {
    interaction: interaction as unknown as Interaction,
    reply,
    followUp,
    editReply,
    respond,
  };
}

function makeCommand(overrides: Partial<Command> = {}): Command {
  return {
    data: { name: 'ping', description: 'Ping' },
    execute: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function setup(command: Command, waitMs = 0) {
  const feature: Feature = { name: 'test', commands: [command] };
  const take = vi.fn().mockReturnValue(waitMs);
  const ctx: AppContext = {
    config: loadConfig({ DISCORD_TOKEN: 't' }),
    db: openDatabase(':memory:'),
    fetch: vi.fn(),
    rateLimiter: { take },
  };
  return { handler: createInteractionHandler([feature], ctx), ctx, take };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createInteractionHandler', () => {
  it('runs the matching command', async () => {
    const execute = vi.fn().mockResolvedValue(undefined);
    const { handler, ctx } = setup(makeCommand({ execute }));
    const { interaction } = fake({ kind: 'chat' });
    await handler(interaction);
    expect(execute).toHaveBeenCalledWith(interaction, ctx);
  });

  it('refuses a rate-limited command privately without running it', async () => {
    const execute = vi.fn().mockResolvedValue(undefined);
    const { handler, take } = setup(makeCommand({ execute }), 4_200);
    const { interaction, reply } = fake({ kind: 'chat' });
    await handler(interaction);
    expect(take).toHaveBeenCalledWith('u1');
    expect(execute).not.toHaveBeenCalled();
    expect(reply).toHaveBeenCalledWith({
      content: "You're doing that too fast. Try again in 5 seconds.",
      flags: MessageFlags.Ephemeral,
    });
  });

  it('does not count or refuse a command that is exempt', async () => {
    const execute = vi.fn().mockResolvedValue(undefined);
    const { handler, take } = setup(makeCommand({ execute, rateLimitExempt: true }), 4_200);
    await handler(fake({ kind: 'chat' }).interaction);
    expect(execute).toHaveBeenCalled();
    expect(take).not.toHaveBeenCalled();
  });

  it('ignores an unknown command name without throwing', async () => {
    const execute = vi.fn().mockResolvedValue(undefined);
    const { handler } = setup(makeCommand({ execute }));
    const { interaction, reply } = fake({ kind: 'chat', commandName: 'nope' });
    await expect(handler(interaction)).resolves.toBeUndefined();
    expect(execute).not.toHaveBeenCalled();
    expect(reply).not.toHaveBeenCalled();
  });

  it('ignores interactions that are neither chat input nor autocomplete', async () => {
    const execute = vi.fn().mockResolvedValue(undefined);
    const { handler } = setup(makeCommand({ execute }));
    const { interaction } = fake({ kind: 'other' });
    await handler(interaction);
    expect(execute).not.toHaveBeenCalled();
  });

  it('runs autocomplete when present', async () => {
    const autocomplete = vi.fn().mockResolvedValue(undefined);
    const { handler, ctx } = setup(makeCommand({ autocomplete }));
    const { interaction } = fake({ kind: 'autocomplete' });
    await handler(interaction);
    expect(autocomplete).toHaveBeenCalledWith(interaction, ctx);
  });

  it('replies with GENERIC_ERROR, ephemeral, when execute throws before replying', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { handler } = setup(
      makeCommand({ execute: vi.fn().mockRejectedValue(new Error('boom')) }),
    );
    const { interaction, reply, followUp, editReply } = fake({ kind: 'chat' });
    await handler(interaction);
    expect(reply).toHaveBeenCalledWith({ content: GENERIC_ERROR, flags: MessageFlags.Ephemeral });
    expect(followUp).not.toHaveBeenCalled();
    expect(editReply).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalled();
  });

  it('replaces the "thinking" placeholder with editReply when execute throws after deferring', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { handler } = setup(
      makeCommand({ execute: vi.fn().mockRejectedValue(new Error('boom')) }),
    );
    const { interaction, reply, followUp, editReply } = fake({ kind: 'chat', deferred: true });
    await handler(interaction);
    expect(editReply).toHaveBeenCalledWith({ content: GENERIC_ERROR });
    expect(followUp).not.toHaveBeenCalled();
    expect(reply).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalled();
  });

  it('uses an ephemeral followUp when execute throws after replying', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { handler } = setup(
      makeCommand({ execute: vi.fn().mockRejectedValue(new Error('boom')) }),
    );
    const { interaction, reply, followUp, editReply } = fake({ kind: 'chat', replied: true });
    await handler(interaction);
    expect(followUp).toHaveBeenCalledWith({
      content: GENERIC_ERROR,
      flags: MessageFlags.Ephemeral,
    });
    expect(reply).not.toHaveBeenCalled();
    expect(editReply).not.toHaveBeenCalled();
  });

  it('uses an ephemeral followUp when execute throws after deferring and then replying', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { handler } = setup(
      makeCommand({ execute: vi.fn().mockRejectedValue(new Error('boom')) }),
    );
    const { interaction, reply, followUp, editReply } = fake({
      kind: 'chat',
      deferred: true,
      replied: true,
    });
    await handler(interaction);
    expect(followUp).toHaveBeenCalledWith({
      content: GENERIC_ERROR,
      flags: MessageFlags.Ephemeral,
    });
    expect(reply).not.toHaveBeenCalled();
    expect(editReply).not.toHaveBeenCalled();
  });

  it('responds with [] when autocomplete throws', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const autocomplete = vi.fn().mockRejectedValue(new Error('boom'));
    const { handler } = setup(makeCommand({ autocomplete }));
    const { interaction, respond } = fake({ kind: 'autocomplete' });
    await handler(interaction);
    expect(respond).toHaveBeenCalledWith([]);
    expect(errorSpy).toHaveBeenCalled();
  });

  it('does not reject when sending the error reply also throws', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { handler } = setup(
      makeCommand({ execute: vi.fn().mockRejectedValue(new Error('boom')) }),
    );
    const { interaction } = fake({
      kind: 'chat',
      reply: vi.fn().mockRejectedValue(new Error('discord down')),
    });
    await expect(handler(interaction)).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalledTimes(2);
  });

  it('does not reject when responding to a failed autocomplete also throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { handler } = setup(
      makeCommand({ autocomplete: vi.fn().mockRejectedValue(new Error('boom')) }),
    );
    const { interaction, respond } = fake({ kind: 'autocomplete' });
    respond.mockRejectedValue(new Error('discord down'));
    await expect(handler(interaction)).resolves.toBeUndefined();
  });
});

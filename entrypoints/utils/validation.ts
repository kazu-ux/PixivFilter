export const isBlockUsers = (value: unknown): value is BlockUser[] =>
  Array.isArray(value) &&
  value.every(
    (user: unknown) =>
      user !== null &&
      typeof user === 'object' &&
      'userName' in user &&
      'userId' in user &&
      typeof user.userName === 'string' &&
      typeof user.userId === 'string'
  );

export const isBlockTags = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((tag) => typeof tag === 'string');

export const isConfig = (
  value: unknown
): value is Pick<Config, 'blockUsers' | 'blockTags'> => {
  if (value === null || typeof value !== 'object') return false;
  const config = value as Record<string, unknown>;
  return isBlockUsers(config.blockUsers) && isBlockTags(config.blockTags);
};

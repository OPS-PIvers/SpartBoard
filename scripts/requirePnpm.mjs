if (!(process.env.npm_config_user_agent ?? '').startsWith('pnpm/')) {
  console.error('This repo uses pnpm only. Run: pnpm run install:all');
  process.exit(1);
}

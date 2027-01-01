// 测试装载钩子的 profile 隔离；只打印路径，不读写原始 profile。
process.stdout.write(process.env.DSH_PROFILE_DIR || '')

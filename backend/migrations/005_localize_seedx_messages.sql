UPDATE messages SET
  title = '项目已创建',
  body = '项目已在测试网上创建，并进入节点认购阶段。'
WHERE message_type = 'project_created';

UPDATE messages SET
  title = '平台收入已记录',
  body = '平台金库收入已入账。'
WHERE message_type = 'platform_income_recorded';

UPDATE messages SET
  title = '已认购节点',
  body = '节点认购已记录到后台。'
WHERE message_type = 'node_subscribed';

UPDATE messages SET
  title = '交易已开启',
  body = '节点认购结束，SeedX 曲线交易已开启。'
WHERE message_type = 'trading_started';

UPDATE messages SET
  title = '已买入代币',
  body = '一笔买入交易已完成并写入后台。'
WHERE message_type = 'buy';

UPDATE messages SET
  title = '已卖出代币',
  body = '一笔卖出交易已完成并写入后台。'
WHERE message_type = 'sell';

UPDATE messages SET
  title = '已产生盈利税',
  body = '本次卖出触发了盈利税计提。'
WHERE message_type = 'profit_tax_charged';

UPDATE messages SET
  title = '已发起质押买入',
  body = '质押代币已转入项目合约，并记录了对应稳定币债务。'
WHERE message_type = 'pledge_created';

UPDATE messages SET
  title = '已解除质押',
  body = '已按比例偿还稳定币债务，并解锁对应质押代币。'
WHERE message_type = 'unpledged';

UPDATE messages SET
  title = '已锁定节点',
  body = '用户代币已锁定为节点份额。'
WHERE message_type = 'node_locked';

UPDATE messages SET
  title = '已领取解锁代币',
  body = '已领取解锁后的节点代币。'
WHERE message_type = 'unlocked_claimed';

UPDATE messages SET
  title = '已领取手续费',
  body = '可领取的项目手续费已提取。'
WHERE message_type = 'fees_claimed';

UPDATE messages SET
  title = '已领取税费',
  body = '可领取的项目税费已提取。'
WHERE message_type = 'taxes_claimed';

UPDATE messages SET
  title = '地板价已上调',
  body = '项目地板价已向上抬升。'
WHERE message_type = 'floor_ratchet';

UPDATE messages SET
  title = '发射失败',
  body = '节点认购结束时未达到全部名额。'
WHERE message_type = 'launch_failed';

UPDATE messages SET
  title = '已领取退款',
  body = '失败项目的节点认购退款已领取。'
WHERE message_type = 'refund_claimed';

UPDATE messages SET
  title = '提案已创建',
  body = '一条治理提案已创建并进入投票阶段。'
WHERE message_type = 'proposal_created';

UPDATE messages SET
  title = '已完成投票',
  body = '一笔治理投票已写入后台。'
WHERE message_type = 'vote_cast';

UPDATE messages SET
  title = '提案已执行',
  body = '治理提案已执行完成。'
WHERE message_type = 'proposal_executed';

UPDATE messages SET
  title = '提案已计票',
  body = '治理提案已在链上完成计票。'
WHERE message_type = 'proposal_tallied';

UPDATE messages SET
  title = '费率参数已更新',
  body = '项目费率参数更新已写入后台。'
WHERE message_type = 'fee_policy_updated';

UPDATE messages SET
  title = '平台收款地址已更新',
  body = '项目的平台收款地址已更新。'
WHERE message_type = 'platform_payout_updated';

UPDATE messages SET
  title = '毕业公告已发布',
  body = '项目已进入毕业公告等待期。'
WHERE message_type = 'graduation_announced';

UPDATE messages SET
  title = '外部池迁移已创建',
  body = '毕业适配器已创建外部流动性池迁移。'
WHERE message_type = 'amm_migration_created';

UPDATE messages SET
  title = '项目已毕业',
  body = '项目已完成 SeedX v1 毕业迁移流程。'
WHERE message_type = 'graduated';

UPDATE messages SET
  title = 'LP 手续费已分账',
  body = '毕业后的 LP 手续费已完成分账。'
WHERE message_type = 'lp_fee_distributed';

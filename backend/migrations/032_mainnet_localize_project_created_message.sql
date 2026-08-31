-- Remove the obsolete testnet wording from mainnet project notifications.
UPDATE `messages`
SET `body` = '项目已在链上创建，并进入节点认购阶段。'
WHERE `message_type` = 'project_created'
  AND `body` = '项目已在测试网上创建，并进入节点认购阶段。';

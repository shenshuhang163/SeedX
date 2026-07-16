UPDATE operation_ledger
SET token_symbol = 'USDT'
WHERE token_symbol = 'Stable';

UPDATE fee_income_ledger
SET token_symbol = 'USDT'
WHERE token_symbol = 'Stable';

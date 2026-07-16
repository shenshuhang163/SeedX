UPDATE graduation_announcements ga
JOIN chain_events ce
  ON ce.tx_hash = ga.announce_tx_hash
 AND ce.event_name = 'GraduationAnnounced'
SET ga.announce_time = ce.block_time
WHERE ce.block_time IS NOT NULL
  AND TIMESTAMPDIFF(SECOND, ga.announce_time, ce.block_time) = 28800;

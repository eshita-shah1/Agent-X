"""Read-only reports over the authoritative records (orders, fills, cash ledger, positions, risk decisions, archive).

Nothing here places an order, changes a limit or stores a result. Amounts are the ones the Mock Exchange booked; where
the execution-price gate has no eligible mark (outside market hours, for example) a value may use the last archived
close, and is then labelled LAST_ARCHIVED_CLOSE. Such a value is for display only: risk decisions never read it.
"""

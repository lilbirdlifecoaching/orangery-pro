-- The reader's 5 Voices order (e.g. "Pioneer,Connector,Guardian,Creative,Nurturer"),
-- from the assessment pipeline. Used to personalise the welcome email.
ALTER TABLE subscribers ADD COLUMN voice_order TEXT;

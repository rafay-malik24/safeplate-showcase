-- =====================================================================================================
-- SafePlate Boston · d1/lookups.sql · fixed lookup rows (after schema.sql). Re-runnable (upserts).
-- Same rows as the MySQL version's 02_lookups.sql.
-- =====================================================================================================

-- Every result code in the inspections file, grouped into SafePlate's categories. Boston has no
-- "conditional pass". 'other' visits appear in a place's history but never as its latest result.
INSERT INTO RESULT_TYPE (result_code, description, category) VALUES
  ('HE_Pass',    'Passed',                             'pass'),
  ('Pass',       'Passed',                             'pass'),
  ('PassViol',   'Passed with violations noted',       'pass'),
  ('NoViol',     'Passed, no violations',              'pass'),
  ('HE_Fail',    'Failed',                             'fail'),
  ('Fail',       'Failed',                             'fail'),
  ('Failed',     'Failed',                             'fail'),
  ('HE_FAILNOR', 'Failed',                             'fail'),
  ('HE_FailExt', 'Failed, more time given to fix',     'fail'),
  ('HE_Hearing', 'Failed, sent to a hearing',          'fail'),
  ('HE_TSOP',    'Permit suspended',                   'closed'),
  ('HE_Closure', 'Closed by the City',                 'closed'),
  ('HE_VolClos', 'Closed voluntarily',                 'closed'),
  ('Closed',     'Closed',                             'closed'),
  ('HE_Filed',   'Filed, no pass or fail given',       'other'),
  ('HE_NotReq',  'Re-inspection not required',         'other'),
  ('HE_OutBus',  'Out of business',                    'other'),
  ('HE_Hold',    'On hold',                            'other'),
  ('HE_Misc',    'Other visit',                        'other'),
  ('DATAERR',    'Data error in the City record',      'other')
ON CONFLICT (result_code) DO UPDATE SET description = excluded.description, category = excluded.category;

INSERT INTO VIOLATION_CATEGORY (category_slug, label) VALUES
  ('temperature',   'Temperature'),
  ('pests',         'Pests'),
  ('hygiene',       'Hygiene'),
  ('storage',       'Food storage'),
  ('equipment',     'Equipment'),
  ('facility',      'Facility'),
  ('documentation', 'Paperwork & training'),
  ('other',         'Other')
ON CONFLICT (category_slug) DO UPDATE SET label = excluded.label;

-- Ids in this order (1 = Allston … 22 = West Roxbury), the same as the MySQL version.
INSERT INTO NEIGHBORHOOD (neighborhood_id, name) VALUES
  (1, 'Allston'), (2, 'Back Bay'), (3, 'Beacon Hill'), (4, 'Brighton'), (5, 'Charlestown'), (6, 'Chinatown'),
  (7, 'Dorchester'), (8, 'Downtown'), (9, 'East Boston'), (10, 'Fenway'), (11, 'Hyde Park'), (12, 'Jamaica Plain'),
  (13, 'Mattapan'), (14, 'Mission Hill'), (15, 'North End'), (16, 'Roslindale'), (17, 'Roxbury'),
  (18, 'South Boston'), (19, 'South Boston Waterfront'), (20, 'South End'), (21, 'West End'), (22, 'West Roxbury')
ON CONFLICT (neighborhood_id) DO UPDATE SET name = excluded.name;

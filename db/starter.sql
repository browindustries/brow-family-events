-- Starter content. Everything here can be changed from the organizer panel on the site.
insert into fam.settings values
('christmas2026','{"title":"Family Christmas","date":"2027-01-09","start":"11:00","plan":"11:00 Doors open, cocoa on\n1:00 Dinner\n3:00 Kids open gifts\n3:30 Gift exchange\n5:00 Cookies, cards and leftovers"}'),
('thanksgiving','{"title":"Thanksgiving","date":"2027-11-20","start":"12:00","plan":"12:00 Doors open, coats off, coffee on\n2:00 Dinner\n4:00 Names get drawn for the gift exchange\n4:30 Pie and football"}'),
('christmas','{"title":"Christmas 2027","date":"2027-12-18","start":"11:00","plan":"11:00 Doors open, cocoa on\n1:00 Dinner\n3:00 Kids open gifts\n3:30 Gift exchange\n5:00 Cookies, cards and leftovers"}')
on conflict do nothing;
insert into fam.dishes(event,course,name) values
('thanksgiving','Mains','Turkey'),('thanksgiving','Mains','Second turkey'),('thanksgiving','Mains','Ham'),
('thanksgiving','Sides','Mashed potatoes'),('thanksgiving','Sides','Gravy'),('thanksgiving','Sides','Stuffing'),('thanksgiving','Sides','Green bean casserole'),('thanksgiving','Sides','Sweet potatoes'),('thanksgiving','Sides','Corn'),('thanksgiving','Sides','Rolls and butter'),('thanksgiving','Sides','Cranberry sauce'),
('thanksgiving','Desserts','Pumpkin pie'),('thanksgiving','Desserts','Apple pie'),('thanksgiving','Desserts','Pecan pie'),
('thanksgiving','Drinks and extras','Drinks and ice'),('thanksgiving','Drinks and extras','Plates, cups and napkins'),('thanksgiving','Drinks and extras','Kid snacks'),
('christmas','Mains','Ham'),('christmas','Mains','Beef roast'),
('christmas','Sides','Cheesy potatoes'),('christmas','Sides','Mac and cheese'),('christmas','Sides','Roasted vegetables'),('christmas','Sides','Salad'),('christmas','Sides','Rolls and butter'),
('christmas','Desserts','Christmas cookies'),('christmas','Desserts','Fudge'),('christmas','Desserts','Gingerbread'),
('christmas','Drinks and extras','Hot cocoa bar'),('christmas','Drinks and extras','Drinks and ice'),('christmas','Drinks and extras','Plates, cups and napkins'),('christmas','Drinks and extras','Breakfast casserole');
insert into fam.fund_items(event,name,cost) values
('thanksgiving','Turkeys and ham',140),('thanksgiving','Table and chair rental',120),('thanksgiving','Plates, cups and ice',40),
('christmas','Ham and roast',150),('christmas','Gifts for the kids',200),('christmas','Table and chair rental',100);
insert into fam.dishes(event,course,name) select 'christmas2026',course,name from fam.dishes where event='christmas' order by pos;

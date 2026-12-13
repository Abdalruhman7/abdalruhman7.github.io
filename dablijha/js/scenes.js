// دبلجها! scene library. Every clip plays from YouTube's own player (embedding allowed, checked 2026-12-13 with YouTube
// oEmbed); nothing is downloaded or stored. a/b = the part used, in seconds (90 s max). The rights line shows on the video
// corner the whole time. Two sections (owner's order 2026-12-13): Disney/Pixar cartoons in the Egyptian Arabic dub, and
// foreign live-action films in English (official Movieclips uploads). Roles = the speaking characters, main ones first.
// Add a scene: an embeddable video id, a/b around the talking, the characters.
(function (root) {
  var DP = 'Disney/Pixar', D = 'Disney';
  var AR = [ // كرتون بالمصري
    { id: 'toy-meet', yt: 'DlTYTV83dyQ', a: 0, b: 90, title: 'وودي يقابل باز', film: 'Toy Story', year: 1995, credit: DP, roles: ['وودي', 'باز يطير'] },
    { id: 'toy-toy', yt: 'YUIiWQq484o', a: 0, b: 90, title: 'انت مجرد لعبة!', film: 'Toy Story', year: 1995, credit: DP, roles: ['وودي', 'باز يطير'] },
    { id: 'toy2-buzz', yt: 'bcpFJAzvNe4', a: 0, b: 90, title: 'مين باز الحقيقي؟', film: 'Toy Story 2', year: 1999, credit: DP, roles: ['وودي', 'باز', 'باز التاني'] },
    { id: 'toy2-jessie', yt: 'fnoZGJ5vujk', a: 0, b: 56, title: 'وودي ضد جيسي', film: 'Toy Story 2', year: 1999, credit: DP, roles: ['وودي', 'جيسي'] },
    { id: 'toy4-forky', yt: 'Lc-nlh2Smdg', a: 0, b: 90, title: 'مش هاسيبك', film: 'Toy Story 4', year: 2019, credit: DP, roles: ['وودي', 'فوركي'] },
    { id: 'nemo-meet', yt: 'Au1FgQH7HyM', a: 0, b: 90, title: 'مرهف يقابل ضوري', film: 'Finding Nemo', year: 2003, credit: DP, roles: ['مرهف', 'ضوري'] },
    { id: 'nemo-whale', yt: 'Cl_ArLd_2eM', a: 0, b: 90, title: 'ضوري بتكلم الحوت', film: 'Finding Nemo', year: 2003, credit: DP, roles: ['ضوري', 'مرهف'] },
    { id: 'mon-date', yt: '0xFBMsW24x8', a: 0, b: 58, title: 'موعد مارد وشوشني', film: 'Monsters, Inc.', year: 2001, credit: DP, roles: ['مارد', 'شوشني'] },
    { id: 'mon-boo', yt: '-uxp4xppAL4', a: 0, b: 90, title: 'مرعوبين من بوو', film: 'Monsters, Inc.', year: 2001, credit: DP, roles: ['شلبي', 'مارد'] },
    { id: 'mon-wake', yt: 'Ayg2l6iC3_w', a: 0, b: 21, title: 'اصحى يا شلبي', film: 'Monsters, Inc.', year: 2001, credit: DP, roles: ['مارد', 'شلبي'] },
    { id: 'lion-hyenas', yt: 'VsnJPdp3m-o', a: 0, b: 90, title: 'افتكرتك حد مهم', film: 'The Lion King', year: 1994, credit: D, roles: ['سكار', 'شنزي', 'بنزاي'] },
    { id: 'lion-scar', yt: 'ffC9VmwKAsA', a: 0, b: 90, title: 'سكار وموفاسا', film: 'The Lion King', year: 1994, credit: D, roles: ['سكار', 'موفاسا', 'زازو'] },
    { id: 'lion-rafiki', yt: 'kSQ-0JWIh6I', a: 0, b: 90, title: 'أبوك عايش جواك', film: 'The Lion King', year: 1994, credit: D, roles: ['رفيقي', 'سمبا'] },
    { id: 'herc-hades', yt: 'Q7c-h4rPStg', a: 0, b: 56, title: 'هاديس اتجنن', film: 'Hercules', year: 1997, credit: D, roles: ['هاديس', 'بين', 'بانيك'] },
    { id: 'mulan-mushu', yt: 'MyuAGlC9YXk', a: 0, b: 90, title: 'الأجداد بعتولي سحلية', film: 'Mulan', year: 1998, credit: D, roles: ['موشو', 'مولان'] },
    { id: 'aladdin-genie', yt: 'Gy4aBuDp01Y', a: 0, b: 55, title: 'مقدرش أديك حريتك', film: 'Aladdin', year: 1992, credit: D, roles: ['علاء الدين', 'الجني'] },
    { id: 'rat-confess', yt: 'bjeWSSyEdNo', a: 0, b: 90, title: 'الاعتراف', film: 'Ratatouille', year: 2007, credit: DP, roles: ['لينجويني', 'كوليت'] },
    { id: 'cars-doc', yt: 'DEf_LEtr_18', a: 0, b: 90, title: 'مهارات دوك', film: 'Cars', year: 2006, credit: DP, roles: ['برق بنزين', 'دوك'] },
    { id: 'bugs-hopper', yt: 'LjMuKVh6nhw', a: 0, b: 90, title: 'النمل مش خدامين', film: "A Bug's Life", year: 1998, credit: DP, roles: ['هوبر', 'فليك'] },
    { id: 'kuzco-yzma', yt: 'z_JQn0Jv6CQ', a: 0, b: 53, title: 'كرونك الغبي', film: "The Emperor's New Groove", year: 2000, credit: D, roles: ['إيزما', 'كرونك'] },
    { id: 'kuzco-pacha', yt: 'KyRiADhBOGo', a: 0, b: 90, title: 'حاكم ومحكوم', film: "The Emperor's New Groove", year: 2000, credit: D, roles: ['كازكو', 'باتشا'] },
    { id: 'lion-timon', yt: 'PrjM8FMgkLo', a: 0, b: 90, title: 'تيمون وبومبا', film: 'The Lion King', year: 1994, credit: D, roles: ['تيمون', 'بومبا', 'سمبا'] },
    { id: 'tarzan-jane', yt: 'hthRCYPpv3w', a: 0, b: 90, title: 'طرزان يقابل جين', film: 'Tarzan', year: 1999, credit: D, roles: ['جين', 'طرزان'] },
    { id: 'lilo-nani', yt: 'ywM8-yRDCTI', a: 0, b: 90, title: 'مطاردة ناني وليلو', film: 'Lilo & Stitch', year: 2002, credit: D, roles: ['ناني', 'ليلو'] },
    { id: 'inc-train', yt: 'M3mprPrq15g', a: 0, b: 90, title: 'البطل يوقف القطر', film: 'The Incredibles', year: 2004, credit: DP, roles: ['مستر إنكريدبل', 'بادي'] },
    { id: 'nemo-pelican', yt: 'GsPU0dljiPc', a: 0, b: 90, title: 'البجعة وضوري', film: 'Finding Nemo', year: 2003, credit: DP, roles: ['مرهف', 'ضوري', 'البجعة'] },
    { id: 'nemo-angler', yt: 'NkDEeSalNJc', a: 0, b: 90, title: 'النور في الضلمة', film: 'Finding Nemo', year: 2003, credit: DP, roles: ['ضوري', 'مرهف'] },
    { id: 'mu-best', yt: 'ShJEPcuTq_8', a: 0, b: 90, title: 'مارد وشلبي في الجامعة', film: 'Monsters University', year: 2013, credit: DP, roles: ['مارد', 'شلبي'] },
    { id: 'bolt-pigeons', yt: 'xlMqt7Fom_8', a: 0, b: 38, title: 'الحمام الصعيدي', film: 'Bolt', year: 2008, credit: D, roles: ['الحمامة الأولى', 'الحمامة التانية', 'بولت'] },
    { id: 'up-russell', yt: 'r-MguRnBG3w', a: 0, b: 62, title: 'مساء الورود اسمي رامز', film: 'Up', year: 2009, credit: DP, roles: ['رامز', 'كارل'] },
    { id: 'cars-mater', yt: 'I1WCnCScovA', a: 0, b: 62, title: 'أعز صديق ليا', film: 'Cars', year: 2006, credit: DP, roles: ['ماطم', 'برق بنزين'] }
  ];
  var EN = [ // أفلام أجنبية بالإنجليزي
    { id: 'rush', yt: '0Rl9Cxc7uZA', a: 8, b: 82, title: 'تفهم كلامي؟', film: 'Rush Hour', year: 1998, credit: 'New Line Cinema', roles: ['كارتر', 'لي'] },
    { id: 'bunk', yt: 'ulwUkaKjgY0', a: 0, b: 62, title: 'السرير الطابقين', film: 'Step Brothers', year: 2008, credit: 'Columbia Pictures', roles: ['برينان', 'ديل'] },
    { id: 'divorce', yt: '_PvuoEb4yeQ', a: 0, b: 75, title: 'إعلان الطلاق', film: 'Step Brothers', year: 2008, credit: 'Columbia Pictures', roles: ['روبرت', 'نانسي', 'برينان', 'ديل'] },
    { id: 'tuna', yt: 'aDJgv1iARPg', a: 5, b: 80, title: 'التونة ضد الأسد', film: 'The Other Guys', year: 2010, credit: 'Columbia Pictures', roles: ['آلن', 'تيري'] },
    { id: 'sound', yt: 'S4AmLcBLZWY', a: 8, b: 80, title: 'أزعج صوت بالعالم', film: 'Dumb and Dumber', year: 1994, credit: 'New Line Cinema', roles: ['لويد', 'هاري', 'الراكب'] },
    { id: 'anchor', yt: 'ZP0mhGmUbr0', a: 5, b: 75, title: 'تهزيء فريق الأخبار', film: 'Anchorman', year: 2004, credit: 'DreamWorks Pictures', roles: ['رون', 'فيرونيكا', 'براين', 'تشامب'] },
    { id: 'hotel', yt: 'E3RQVcNUcTA', a: 0, b: 60, title: 'عطني إياه', film: 'Home Alone 2', year: 1992, credit: '20th Century Fox', roles: ['كيفن', 'موظف الفندق'] },
    { id: 'checkin', yt: 'XMt98-MEWmw', a: 0, b: 70, title: 'الحجز بالفندق', film: 'The Hangover', year: 2009, credit: 'Warner Bros.', roles: ['فيل', 'ستو', 'آلن', 'موظف الاستقبال'] },
    { id: 'toast', yt: 'xe6kO-SJYCk', a: 0, b: 85, title: 'خطبة آلن', film: 'The Hangover Part II', year: 2011, credit: 'Warner Bros.', roles: ['آلن', 'ستو'] },
    { id: 'muffin', yt: 'mFl8nzZuExE', a: 0, b: 75, title: 'رجل المافن', film: 'Shrek', year: 2001, credit: 'DreamWorks Animation', roles: ['اللورد فاركواد', 'جنجي'] },
    { id: 'elf-angry', yt: 'bcmz8T454cQ', a: 5, b: 95, title: 'القزم العصبي', film: 'Elf', year: 2003, credit: 'New Line Cinema', roles: ['بادي', 'مايلز'] },
    { id: 'elf-throne', yt: '-vZdvDjkm8w', a: 5, b: 95, title: 'عرش الأكاذيب', film: 'Elf', year: 2003, credit: 'New Line Cinema', roles: ['بادي', 'سانتا المزيف'] },
    { id: 'elf-ninny', yt: 'EwUqlNeF2pg', a: 5, b: 93, title: 'أنا قزم فاشل', film: 'Elf', year: 2003, credit: 'New Line Cinema', roles: ['بادي', 'رئيس الأقزام'] },
    { id: 'elf-dinner', yt: 'uq-dgs2vCkk', a: 5, b: 95, title: 'العشا مع العيلة', film: 'Elf', year: 2003, credit: 'New Line Cinema', roles: ['بادي', 'والتر', 'إيميلي', 'مايكل'] },
    { id: 'mean-plastics', yt: 're5veV2F7eY', a: 5, b: 95, title: 'لقاء البلاستيكيات', film: 'Mean Girls', year: 2004, credit: 'Paramount Pictures', roles: ['كيدي', 'ريجينا', 'جريتشن', 'كارين'] },
    { id: 'mean-sweat', yt: 'W8_POt2KlfQ', a: 5, b: 76, title: 'بنطلون رياضي يوم الإثنين', film: 'Mean Girls', year: 2004, credit: 'Paramount Pictures', roles: ['ريجينا', 'جريتشن', 'كارين', 'كيدي'] },
    { id: 'zoo-center', yt: 'NQ-8IuUkJJc', a: 5, b: 95, title: 'مركز اللي ما يعرفون يقرون', film: 'Zoolander', year: 2001, credit: 'Paramount Pictures', roles: ['ديريك', 'ماتيلدا'] },
    { id: 'zoo-brah', yt: 'KeX9BXnD6D4', a: 5, b: 95, title: 'مو أخوك', film: 'Zoolander', year: 2001, credit: 'Paramount Pictures', roles: ['ديريك', 'هانسل'] },
    { id: 'doubt-voices', yt: '6wC2DqFJ7UE', a: 5, b: 95, title: 'أسوي أصوات', film: 'Mrs. Doubtfire', year: 1993, credit: '20th Century Fox', roles: ['دانيال', 'الموظف'] },
    { id: 'doubt-cake', yt: '7m8_QLnRBFo', a: 5, b: 95, title: 'وجه الكيكة', film: 'Mrs. Doubtfire', year: 1993, credit: '20th Century Fox', roles: ['مسز داوتفاير', 'الموظفة'] },
    { id: 'doubt-woman', yt: '7hsAbjmNpKU', a: 5, b: 95, title: 'تقدر تخليني امرأة؟', film: 'Mrs. Doubtfire', year: 1993, credit: '20th Century Fox', roles: ['دانيال', 'فرانك', 'جاك'] },
    { id: 'talla-grace', yt: 'i1Nh_3JCFj8', a: 5, b: 95, title: 'دعاء العشا', film: 'Talladega Nights', year: 2006, credit: 'Columbia Pictures', roles: ['ريكي', 'كارلي', 'كال', 'الجد'] },
    { id: 'talla-shake', yt: 'YXmD6qdDCDE', a: 5, b: 95, title: 'شيك آند بيك', film: 'Talladega Nights', year: 2006, credit: 'Columbia Pictures', roles: ['ريكي', 'كال'] },
    { id: 'mask-doc', yt: '65zxlKP7dow', a: 5, b: 95, title: 'القناع الشرير', film: 'The Mask', year: 1994, credit: 'New Line Cinema', roles: ['ستانلي', 'الدكتور نيومان'] },
    { id: 'ap-scott', yt: 'ZywVV0T5DcA', a: 5, b: 95, title: 'دكتور إيفل يقابل ولده', film: 'Austin Powers', year: 1997, credit: 'New Line Cinema', roles: ['دكتور إيفل', 'سكوت', 'رقم ٢'] },
    { id: 'jumanji', yt: 'C0NVo07t9UI', a: 5, b: 95, title: 'اختار شخصيتك', film: 'Jumanji: Welcome to the Jungle', year: 2017, credit: 'Columbia Pictures', roles: ['سبنسر', 'فريدج', 'بيثاني', 'مارثا'] },
    { id: 'ha-pizza', yt: 'S7OWoc-j8qQ', a: 3, b: 93, title: 'كيفن وعامل البيتزا', film: 'Home Alone', year: 1990, credit: '20th Century Fox', roles: ['كيفن', 'عامل البيتزا', 'جوني (الفيلم)'] },
    { id: 'ha-marv', yt: 'tpfOhYRYv80', a: 3, b: 93, title: 'كيفن يخوّف مارف', film: 'Home Alone', year: 1990, credit: '20th Century Fox', roles: ['كيفن', 'مارف', 'هاري'] },
    { id: 'ha2-hotel', yt: 'h_bUcNjmuSk', a: 3, b: 93, title: 'كيفن في الفندق', film: 'Home Alone 2: Lost in New York', year: 1992, credit: '20th Century Fox', roles: ['كيفن', 'موظف الفندق', 'سيدريك'] },
    { id: 'liar-court', yt: 'geiS49_p84Q', a: 3, b: 93, title: 'ما أقدر أكذب!', film: 'Liar Liar', year: 1997, credit: 'Universal Pictures', roles: ['فليتشر', 'القاضي', 'سامانثا'] },
    { id: 'nacho-meet', yt: 'tkRvLFdrbTU', a: 3, b: 93, title: 'ناتشو يقابل إسكيليتو', film: 'Nacho Libre', year: 2006, credit: 'Paramount Pictures', roles: ['ناتشو', 'إسكيليتو'] },
    { id: 'nacho-listen', yt: 'aoXg7SSmGyk', a: 3, b: 93, title: 'اسمع كلام إغناسيو', film: 'Nacho Libre', year: 2006, credit: 'Paramount Pictures', roles: ['ناتشو', 'إسكيليتو'] },
    { id: 'evil-sharks', yt: '2NdymhVOFF8', a: 3, b: 60, title: 'قروش بالليزر', film: 'Austin Powers', year: 1997, credit: 'New Line Cinema', roles: ['دكتور إيفل', 'رقم 2'] },
    { id: 'hang-doctor', yt: 'y_5YoG-iXjQ', a: 3, b: 93, title: 'وين الدكتور؟', film: 'The Hangover', year: 2009, credit: 'Warner Bros.', roles: ['فيل', 'ستو', 'آلن', 'الدكتور'] },
    { id: 'step-awake', yt: 'IF-3dxM0df8', a: 3, b: 93, title: 'انت صاحي؟', film: 'Step Brothers', year: 2008, credit: 'Columbia Pictures', roles: ['برينان', 'ديل'] },
    { id: 'rock-schedule', yt: '_xiz8CnP1-0', a: 3, b: 93, title: 'الجدول الجديد', film: 'School of Rock', year: 2003, credit: 'Paramount Pictures', roles: ['ديوي', 'سمر', 'طالب'] },
    { id: 'doubt-flash', yt: 'tGxxl7LOe_4', a: 3, b: 93, title: 'هبّة حرارة', film: 'Mrs. Doubtfire', year: 1993, credit: '20th Century Fox', roles: ['مسز داوتفاير', 'ستو', 'ميراندا'] },
    { id: 'spidey-flash', yt: 'jM7Eou4bV-Q', a: 3, b: 93, title: 'بيتر ضد فلاش', film: 'Spider-Man', year: 2002, credit: 'Columbia Pictures', roles: ['بيتر', 'فلاش', 'ماري جين'] }
  ];
  AR.forEach(function (s) { s.lang = 'ar'; });
  EN.forEach(function (s) { s.lang = 'en'; });
  var S = AR.concat(EN), byId = {};
  S.forEach(function (s) { byId[s.id] = s; });
  (root.DB || (root.DB = {})).scenes = { list: S, byId: byId,
    groups: [{ lang: 'ar', name: '🎨 كرتون بالمصري' }, { lang: 'en', name: '🎬 أفلام أجنبية (إنجليزي)' }] };
  if (typeof module !== 'undefined') module.exports = root.DB.scenes;
})(typeof window !== 'undefined' ? window : globalThis);

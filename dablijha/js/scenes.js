// دبلجها! scene library. Every clip plays from YouTube's own player (embedding allowed, checked 2026-12-13 with YouTube
// oEmbed); nothing is downloaded or stored. a/b = the part used, in seconds (90 s max). The rights line shows on the video
// corner the whole time. Two sections (owner's order 2026-12-13): Disney/Pixar cartoons in the Egyptian Arabic dub, and
// foreign live-action films in English (official Movieclips uploads). Roles = the speaking characters, main ones first.
// Add a scene: an embeddable video id, a/b around the talking, the characters.
(function (root) {
  var DP = 'Disney/Pixar', D = 'Disney';
  var AR = [ // كرتون بالمصري
    { id: 'toy-meet', yt: 'DlTYTV83dyQ', a: 7, b: 40.3, title: 'وودي يقابل باز', film: 'Toy Story', year: 1995, credit: DP, roles: ['وودي', 'باز يطير'] },
    { id: 'toy-toy', yt: 'YUIiWQq484o', a: 24.8, b: 54.8, title: 'انت مجرد لعبة!', film: 'Toy Story', year: 1995, credit: DP, roles: ['وودي', 'باز يطير'] },
    { id: 'toy2-buzz', yt: 'bcpFJAzvNe4', a: 29, b: 61.8, title: 'مين باز الحقيقي؟', film: 'Toy Story 2', year: 1999, credit: DP, roles: ['وودي', 'باز', 'باز التاني'] },
    { id: 'toy2-jessie', yt: 'fnoZGJ5vujk', a: 0, b: 30, title: 'وودي ضد جيسي', film: 'Toy Story 2', year: 1999, credit: DP, roles: ['وودي', 'جيسي'] },
    { id: 'toy4-forky', yt: 'Lc-nlh2Smdg', a: 15, b: 45.9, title: 'مش هاسيبك', film: 'Toy Story 4', year: 2019, credit: DP, roles: ['وودي', 'فوركي'] },
    { id: 'nemo-meet', yt: 'Au1FgQH7HyM', a: 16, b: 46.3, title: 'مرهف يقابل ضوري', film: 'Finding Nemo', year: 2003, credit: DP, roles: ['مرهف', 'ضوري'] },
    { id: 'nemo-whale', yt: 'Cl_ArLd_2eM', a: 18, b: 49.4, title: 'ضوري بتكلم الحوت', film: 'Finding Nemo', year: 2003, credit: DP, roles: ['ضوري', 'مرهف'] },
    { id: 'mon-date', yt: '0xFBMsW24x8', a: 27, b: 57, title: 'موعد مارد وشوشني', film: 'Monsters, Inc.', year: 2001, credit: DP, roles: ['مارد', 'شوشني'] },
    { id: 'mon-boo', yt: '-uxp4xppAL4', a: 60, b: 90, title: 'مرعوبين من بوو', film: 'Monsters, Inc.', year: 2001, credit: DP, roles: ['شلبي', 'مارد'] },
    { id: 'mon-wake', yt: 'Ayg2l6iC3_w', a: 0, b: 20, title: 'اصحى يا شلبي', film: 'Monsters, Inc.', year: 2001, credit: DP, roles: ['مارد', 'شلبي'] },
    { id: 'lion-hyenas', yt: 'VsnJPdp3m-o', a: 53, b: 73, title: 'افتكرتك حد مهم', film: 'The Lion King', year: 1994, credit: D, roles: ['سكار', 'شنزي', 'بنزاي'] },
    { id: 'lion-scar', yt: 'ffC9VmwKAsA', a: 32, b: 62.7, title: 'سكار وموفاسا', film: 'The Lion King', year: 1994, credit: D, roles: ['سكار', 'موفاسا', 'زازو'] },
    { id: 'lion-rafiki', yt: 'kSQ-0JWIh6I', a: 68, b: 98, title: 'أبوك عايش جواك', film: 'The Lion King', year: 1994, credit: D, roles: ['رفيقي', 'سمبا'] },
    { id: 'herc-hades', yt: 'Q7c-h4rPStg', a: 8, b: 38, title: 'هاديس اتجنن', film: 'Hercules', year: 1997, credit: D, roles: ['هاديس', 'بين', 'بانيك'] },
    { id: 'mulan-mushu', yt: 'MyuAGlC9YXk', a: 0, b: 30, title: 'الأجداد بعتولي سحلية', film: 'Mulan', year: 1998, credit: D, roles: ['موشو', 'مولان'] },
    { id: 'aladdin-genie', yt: 'Gy4aBuDp01Y', a: 1, b: 34.1, title: 'مقدرش أديك حريتك', film: 'Aladdin', year: 1992, credit: D, roles: ['علاء الدين', 'الجني'] },
    { id: 'rat-confess', yt: 'bjeWSSyEdNo', a: 37, b: 67.8, title: 'الاعتراف', film: 'Ratatouille', year: 2007, credit: DP, roles: ['لينجويني', 'كوليت'] },
    { id: 'cars-doc', yt: 'DEf_LEtr_18', a: 4, b: 34, title: 'مهارات دوك', film: 'Cars', year: 2006, credit: DP, roles: ['برق بنزين', 'دوك'] },
    { id: 'bugs-hopper', yt: 'LjMuKVh6nhw', a: 38, b: 68.8, title: 'النمل مش خدامين', film: "A Bug's Life", year: 1998, credit: DP, roles: ['هوبر', 'فليك'] },
    { id: 'kuzco-yzma', yt: 'z_JQn0Jv6CQ', a: 14, b: 42.3, title: 'كرونك الغبي', film: "The Emperor's New Groove", year: 2000, credit: D, roles: ['إيزما', 'كرونك'] },
    { id: 'lion-timon', yt: 'PrjM8FMgkLo', a: 34, b: 65.6, title: 'تيمون وبومبا', film: 'The Lion King', year: 1994, credit: D, roles: ['تيمون', 'بومبا', 'سمبا'] },
    { id: 'tarzan-jane', yt: 'hthRCYPpv3w', a: 31, b: 61, title: 'طرزان يقابل جين', film: 'Tarzan', year: 1999, credit: D, roles: ['جين', 'طرزان'] },
    { id: 'nemo-pelican', yt: 'GsPU0dljiPc', a: 45, b: 75.8, title: 'البجعة وضوري', film: 'Finding Nemo', year: 2003, credit: DP, roles: ['مرهف', 'ضوري', 'البجعة'] },
    { id: 'nemo-angler', yt: 'NkDEeSalNJc', a: 27, b: 57, title: 'النور في الضلمة', film: 'Finding Nemo', year: 2003, credit: DP, roles: ['ضوري', 'مرهف'] },
    { id: 'mu-best', yt: 'ShJEPcuTq_8', a: 53.8, b: 84.1, title: 'مارد وشلبي في الجامعة', film: 'Monsters University', year: 2013, credit: DP, roles: ['مارد', 'شلبي'] },
    { id: 'bolt-pigeons', yt: 'xlMqt7Fom_8', a: 1, b: 28.9, title: 'الحمام الصعيدي', film: 'Bolt', year: 2008, credit: D, roles: ['الحمامة الأولى', 'الحمامة التانية', 'بولت'] },
    { id: 'up-russell', yt: 'r-MguRnBG3w', a: 1, b: 31, title: 'مساء الورود اسمي رامز', film: 'Up', year: 2009, credit: DP, roles: ['رامز', 'كارل'] },
    { id: 'cars-mater', yt: 'I1WCnCScovA', a: 3, b: 33, title: 'أعز صديق ليا', film: 'Cars', year: 2006, credit: DP, roles: ['ماطم', 'برق بنزين'] },
    { id: 'inside-dinner', yt: 'Rr1ZM50LbYA', a: 2, b: 27.3, title: 'عشاء العيلة', film: 'Inside Out', year: 2015, credit: DP, roles: ['الأم', 'الأب', 'رايلي', 'غضب'] },
    { id: 'inside-school', yt: 'Lfa4kiVUDLQ', a: 16, b: 46.7, title: 'أول يوم مدرسة', film: 'Inside Out', year: 2015, credit: DP, roles: ['فرح', 'خوف', 'المدرّسة', 'رايلي'] },
    { id: 'zoo-sloth', yt: 'I68WyPYcQIo', a: 43, b: 74.1, title: 'فلاش الكسلان', film: 'Zootopia', year: 2016, credit: D, roles: ['جودي', 'نيك', 'فلاش'] },
    { id: 'nemo-tank', yt: '6STF3A1awGU', a: 37, b: 68.4, title: 'خطة الهروب من الحوض', film: 'Finding Nemo', year: 2003, credit: DP, roles: ['جيل', 'نيمو', 'خوخة', 'سمكة البالون'] },
    { id: 'nemo-shark', yt: '8NGrnFyyR9E', a: 27, b: 57, title: 'حفلة القروش', film: 'Finding Nemo', year: 2003, credit: DP, roles: ['بشوش', 'مرهف', 'ضوري', 'القرش التاني'] },
    { id: 'toy3-lotso', yt: 'l0fddcMjriI', a: 43, b: 63, title: 'لوطسو أبو الأحضان', film: 'Toy Story 3', year: 2010, credit: DP, roles: ['لوطسو', 'باز', 'جيسي', 'ريكس'] },
    { id: 'bh6-baymax', yt: 'GoyKVL4Yr4U', a: 31, b: 61, title: 'أنا اسمي بيماكس', film: 'Big Hero 6', year: 2014, credit: D, roles: ['هيرو', 'بيماكس', 'تاداشي'] }
  ];
  var EN = [ // أفلام أجنبية بالإنجليزي
    { id: 'rush', yt: '0Rl9Cxc7uZA', a: 38, b: 68.4, title: 'تفهم كلامي؟', film: 'Rush Hour', year: 1998, credit: 'New Line Cinema', roles: ['كارتر', 'لي'] },
    { id: 'bunk', yt: 'ulwUkaKjgY0', a: 2, b: 33.7, title: 'السرير الطابقين', film: 'Step Brothers', year: 2008, credit: 'Columbia Pictures', roles: ['برينان', 'ديل'] },
    { id: 'divorce', yt: '_PvuoEb4yeQ', a: 9.9, b: 40.9, title: 'إعلان الطلاق', film: 'Step Brothers', year: 2008, credit: 'Columbia Pictures', roles: ['روبرت', 'نانسي', 'برينان', 'ديل'] },
    { id: 'tuna', yt: 'aDJgv1iARPg', a: 48, b: 80.3, title: 'التونة ضد الأسد', film: 'The Other Guys', year: 2010, credit: 'Columbia Pictures', roles: ['آلن', 'تيري'] },
    { id: 'sound', yt: 'S4AmLcBLZWY', a: 20.8, b: 50.8, title: 'أزعج صوت بالعالم', film: 'Dumb and Dumber', year: 1994, credit: 'New Line Cinema', roles: ['لويد', 'هاري', 'الراكب'] },
    { id: 'anchor', yt: 'ZP0mhGmUbr0', a: 32, b: 62, title: 'تهزيء فريق الأخبار', film: 'Anchorman', year: 2004, credit: 'DreamWorks Pictures', roles: ['رون', 'فيرونيكا', 'براين', 'تشامب'] },
    { id: 'hotel', yt: 'E3RQVcNUcTA', a: 1, b: 31, title: 'عطني إياه', film: 'Home Alone 2', year: 1992, credit: '20th Century Fox', roles: ['كيفن', 'موظف الفندق'] },
    { id: 'checkin', yt: 'XMt98-MEWmw', a: 40, b: 70, title: 'الحجز بالفندق', film: 'The Hangover', year: 2009, credit: 'Warner Bros.', roles: ['فيل', 'ستو', 'آلن', 'موظف الاستقبال'] },
    { id: 'toast', yt: 'xe6kO-SJYCk', a: 14, b: 47.3, title: 'خطبة آلن', film: 'The Hangover Part II', year: 2011, credit: 'Warner Bros.', roles: ['آلن', 'ستو'] },
    { id: 'muffin', yt: 'mFl8nzZuExE', a: 11, b: 41.5, title: 'رجل المافن', film: 'Shrek', year: 2001, credit: 'DreamWorks Animation', roles: ['اللورد فاركواد', 'جنجي'] },
    { id: 'elf-angry', yt: 'bcmz8T454cQ', a: 46, b: 76.5, title: 'القزم العصبي', film: 'Elf', year: 2003, credit: 'New Line Cinema', roles: ['بادي', 'مايلز'] },
    { id: 'elf-throne', yt: '-vZdvDjkm8w', a: 42, b: 73.9, title: 'عرش الأكاذيب', film: 'Elf', year: 2003, credit: 'New Line Cinema', roles: ['بادي', 'سانتا المزيف'] },
    { id: 'elf-ninny', yt: 'EwUqlNeF2pg', a: 60, b: 91.8, title: 'أنا قزم فاشل', film: 'Elf', year: 2003, credit: 'New Line Cinema', roles: ['بادي', 'رئيس الأقزام'] },
    { id: 'elf-dinner', yt: 'uq-dgs2vCkk', a: 14, b: 44.8, title: 'العشا مع العيلة', film: 'Elf', year: 2003, credit: 'New Line Cinema', roles: ['بادي', 'والتر', 'إيميلي', 'مايكل'] },
    { id: 'mean-plastics', yt: 're5veV2F7eY', a: 21, b: 51.9, title: 'لقاء البلاستيكيات', film: 'Mean Girls', year: 2004, credit: 'Paramount Pictures', roles: ['كيدي', 'ريجينا', 'جريتشن', 'كارين'] },
    { id: 'mean-sweat', yt: 'W8_POt2KlfQ', a: 5, b: 35, title: 'بنطلون رياضي يوم الإثنين', film: 'Mean Girls', year: 2004, credit: 'Paramount Pictures', roles: ['ريجينا', 'جريتشن', 'كارين', 'كيدي'] },
    { id: 'zoo-center', yt: 'NQ-8IuUkJJc', a: 5, b: 36.1, title: 'مركز اللي ما يعرفون يقرون', film: 'Zoolander', year: 2001, credit: 'Paramount Pictures', roles: ['ديريك', 'ماتيلدا'] },
    { id: 'zoo-brah', yt: 'KeX9BXnD6D4', a: 7, b: 37, title: 'مو أخوك', film: 'Zoolander', year: 2001, credit: 'Paramount Pictures', roles: ['ديريك', 'هانسل'] },
    { id: 'doubt-cake', yt: '7m8_QLnRBFo', a: 65, b: 95, title: 'وجه الكيكة', film: 'Mrs. Doubtfire', year: 1993, credit: '20th Century Fox', roles: ['مسز داوتفاير', 'الموظفة'] },
    { id: 'doubt-woman', yt: '7hsAbjmNpKU', a: 53, b: 84.1, title: 'تقدر تخليني امرأة؟', film: 'Mrs. Doubtfire', year: 1993, credit: '20th Century Fox', roles: ['دانيال', 'فرانك', 'جاك'] },
    { id: 'talla-grace', yt: 'i1Nh_3JCFj8', a: 33, b: 65.3, title: 'دعاء العشا', film: 'Talladega Nights', year: 2006, credit: 'Columbia Pictures', roles: ['ريكي', 'كارلي', 'كال', 'الجد'] },
    { id: 'talla-shake', yt: 'YXmD6qdDCDE', a: 11, b: 41.4, title: 'شيك آند بيك', film: 'Talladega Nights', year: 2006, credit: 'Columbia Pictures', roles: ['ريكي', 'كال'] },
    { id: 'mask-doc', yt: '65zxlKP7dow', a: 5, b: 35, title: 'القناع الشرير', film: 'The Mask', year: 1994, credit: 'New Line Cinema', roles: ['ستانلي', 'الدكتور نيومان'] },
    { id: 'ap-scott', yt: 'ZywVV0T5DcA', a: 60.5, b: 90.5, title: 'دكتور إيفل يقابل ولده', film: 'Austin Powers', year: 1997, credit: 'New Line Cinema', roles: ['دكتور إيفل', 'سكوت', 'رقم ٢'] },
    { id: 'jumanji', yt: 'C0NVo07t9UI', a: 156, b: 186.7, title: 'اختار شخصيتك', film: 'Jumanji: Welcome to the Jungle', year: 2017, credit: 'Columbia Pictures', roles: ['سبنسر', 'فريدج', 'بيثاني', 'مارثا'] },
    { id: 'ha-marv', yt: 'tpfOhYRYv80', a: 33.8, b: 64.1, title: 'كيفن يخوّف مارف', film: 'Home Alone', year: 1990, credit: '20th Century Fox', roles: ['كيفن', 'مارف', 'هاري'] },
    { id: 'ha2-hotel', yt: 'h_bUcNjmuSk', a: 31, b: 61.5, title: 'كيفن في الفندق', film: 'Home Alone 2: Lost in New York', year: 1992, credit: '20th Century Fox', roles: ['كيفن', 'موظف الفندق', 'سيدريك'] },
    { id: 'liar-court', yt: 'geiS49_p84Q', a: 59.7, b: 90.1, title: 'ما أقدر أكذب!', film: 'Liar Liar', year: 1997, credit: 'Universal Pictures', roles: ['فليتشر', 'القاضي', 'سامانثا'] },
    { id: 'nacho-meet', yt: 'tkRvLFdrbTU', a: 45, b: 75, title: 'ناتشو يقابل إسكيليتو', film: 'Nacho Libre', year: 2006, credit: 'Paramount Pictures', roles: ['ناتشو', 'إسكيليتو'] },
    { id: 'nacho-listen', yt: 'aoXg7SSmGyk', a: 21, b: 52.3, title: 'اسمع كلام إغناسيو', film: 'Nacho Libre', year: 2006, credit: 'Paramount Pictures', roles: ['ناتشو', 'إسكيليتو'] },
    { id: 'evil-sharks', yt: '2NdymhVOFF8', a: 3, b: 33.5, title: 'قروش بالليزر', film: 'Austin Powers', year: 1997, credit: 'New Line Cinema', roles: ['دكتور إيفل', 'رقم 2'] },
    { id: 'hang-doctor', yt: 'y_5YoG-iXjQ', a: 57, b: 90.4, title: 'وين الدكتور؟', film: 'The Hangover', year: 2009, credit: 'Warner Bros.', roles: ['فيل', 'ستو', 'آلن', 'الدكتور'] },
    { id: 'rock-schedule', yt: '_xiz8CnP1-0', a: 54, b: 84, title: 'الجدول الجديد', film: 'School of Rock', year: 2003, credit: 'Paramount Pictures', roles: ['ديوي', 'سمر', 'طالب'] },
    { id: 'doubt-flash', yt: 'tGxxl7LOe_4', a: 16, b: 46, title: 'هبّة حرارة', film: 'Mrs. Doubtfire', year: 1993, credit: '20th Century Fox', roles: ['مسز داوتفاير', 'ستو', 'ميراندا'] },
    { id: 'goonies-chunk', yt: 'ROhFRFmHexM', a: 1, b: 31, title: 'تشنك يعترف بكل شي', film: 'The Goonies', year: 1985, credit: 'Warner Bros.', roles: ['تشنك', 'ماما فراتيلي', 'فرانسيس', 'جيك'] },
    { id: 'dozen-dinner', yt: '1ZVwo_elP7Y', a: 6, b: 36.3, title: 'عشاء 12 ولد', film: 'Cheaper by the Dozen', year: 2003, credit: '20th Century Fox', roles: ['الأب', 'الأم', 'جيك', 'جيسيكا'] },
    { id: 'spykids-story', yt: 'AHHH770W4Wk', a: 0, b: 30, title: 'الزواج مهمة سرية', film: 'Spy Kids', year: 2001, credit: 'Dimension Films', roles: ['الأم', 'كارمن', 'جوني'] }
  ];
  AR.forEach(function (s) { s.lang = 'ar'; });
  EN.forEach(function (s) { s.lang = 'en'; });
  var S = AR.concat(EN), byId = {};
  S.forEach(function (s) { byId[s.id] = s; });
  (root.DB || (root.DB = {})).scenes = { list: S, byId: byId,
    groups: [{ lang: 'ar', name: '🎨 كرتون بالمصري' }, { lang: 'en', name: '🎬 أفلام أجنبية (إنجليزي)' }] };
  if (typeof module !== 'undefined') module.exports = root.DB.scenes;
})(typeof window !== 'undefined' ? window : globalThis);

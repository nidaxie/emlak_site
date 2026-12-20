// YUVA demo data set. Every name, company, phone, tax/licence number, price,
// area and street below is fictional and synthetic. E-mail addresses use the
// reserved example.com domain. Streets carry the "Demo" prefix so a generated
// address never names a real building.

export const DEMO_NOTE =
  'Bu kayıt YUVA demo veri setinin parçasıdır; firma, kişi, adres, fiyat ve görseller kurgusal ve temsilidir.';

// Shared demo password lives only in the untracked credentials file written
// by seed.mjs (see YUVA_DEMO_PASSWORD there).

// ---------------------------------------------------------------- users

export const INDIVIDUALS = [
  { key: 'zeynep', email: 'demo.zeynep.arslan@example.com', firstName: 'Zeynep', lastName: 'Arslan', phone: '0500 000 11 01', month: '2026-07-08' },
  { key: 'mert', email: 'demo.mert.kocak@example.com', firstName: 'Mert', lastName: 'Koçak', phone: '0500 000 11 02', month: '2026-08-19' },
  { key: 'selin', email: 'demo.selin.ertugrul@example.com', firstName: 'Selin', lastName: 'Ertuğrul', phone: '0500 000 11 03', month: '2026-10-05' },
];

// type: AGENT | CONTRACTOR | CONSTRUCTION_COMPANY
// state: APPROVED | PENDING | REJECTED
export const PROFESSIONALS = [
  // ---- approved estate agents
  {
    key: 'meridyen', type: 'AGENT', state: 'APPROVED', email: 'demo.meridyen@example.com',
    companyName: 'Meridyen Gayrimenkul', firstName: 'Hakan', lastName: 'Özdemir', phone: '0500 000 21 01',
    taxNumber: '9000002101', city: 'Konya', district: 'Selçuklu',
    address: 'Yazır Mahallesi Demo Meridyen Sokak No: 4 Selçuklu/Konya',
    registered: '2026-07-02', submitted: '2026-07-03', reviewed: '2026-07-04',
    brand: { primary: '#1f4e79', accent: '#e0a43a', mark: 'M', style: 'compass' },
    description:
      'Meridyen Gayrimenkul, Selçuklu ve Meram bölgesinde konut alım-satım ve kiralama süreçlerinde danışmanlık veren kurgusal bir demo emlak ofisidir. Portföyündeki her ilanı yerinde inceleyerek fotoğraflar, tapu ve iskân bilgilerini alıcıyla şeffaf biçimde paylaşır.',
    showcaseDescription: 'Selçuklu ve Meram’da seçkin konut portföyü',
  },
  {
    key: 'ardic', type: 'AGENT', state: 'APPROVED', email: 'demo.ardic@example.com',
    companyName: 'Ardıç Emlak Danışmanlığı', firstName: 'Derya', lastName: 'Şahin', phone: '0500 000 21 02',
    taxNumber: '9000002102', city: 'Konya', district: 'Meram',
    address: 'Havzan Mahallesi Demo Ardıç Caddesi No: 18 Meram/Konya',
    registered: '2026-08-11', submitted: '2026-08-12', reviewed: '2026-08-14',
    brand: { primary: '#2f6b3b', accent: '#c9d97a', mark: 'A', style: 'leaf' },
    description:
      'Ardıç Emlak Danışmanlığı; villa, kiralık konut ve ofis segmentinde çalışan kurgusal bir demo danışmanlık firmasıdır. Kiralama sürecinde sözleşme, demirbaş listesi ve teslim tutanağını tek dosyada hazırlar.',
    showcaseDescription: 'Villa, kiralık daire ve ofiste butik danışmanlık',
  },
  {
    key: 'vadi', type: 'AGENT', state: 'APPROVED', email: 'demo.vadi@example.com',
    companyName: 'Vadi Gayrimenkul', firstName: 'Murat', lastName: 'Çelik', phone: '0500 000 21 03',
    taxNumber: '9000002103', city: 'Konya', district: 'Karatay',
    address: 'Fetih Mahallesi Demo Vadi Sokak No: 7 Karatay/Konya',
    registered: '2026-09-15', submitted: '2026-09-16', reviewed: '2026-09-18',
    brand: { primary: '#7a3e2b', accent: '#e9b872', mark: 'V', style: 'valley' },
    description:
      'Vadi Gayrimenkul, Karatay ve Meram’da müstakil ev ve kiralık daire ilanlarına odaklanan kurgusal bir demo emlak ofisidir. Aileler için okul, ulaşım ve bütçe önceliklerine göre kısa liste hazırlar.',
    showcaseDescription: 'Karatay ve Meram’da aile odaklı konut seçenekleri',
  },
  // ---- approved construction companies
  {
    key: 'arven', type: 'CONSTRUCTION_COMPANY', state: 'APPROVED', email: 'demo.arven@example.com',
    companyName: 'Arven Yapı', firstName: 'Ozan', lastName: 'Kaplan', phone: '0500 000 31 01',
    taxNumber: '9000003101', licence: 'DEMO-YM-42-3101', city: 'Konya', district: 'Selçuklu',
    address: 'Yazır Mahallesi Demo Arven Caddesi No: 21 Selçuklu/Konya',
    registered: '2026-07-21', submitted: '2026-07-22', reviewed: '2026-07-24',
    brand: { primary: '#23395d', accent: '#f2a541', mark: 'AY', style: 'blocks' },
    description:
      'Arven Yapı, Konya’da orta ölçekli konut projeleri geliştiren kurgusal bir demo inşaat firmasıdır. Projelerinde ortak yaşam alanlarını, otopark kapasitesini ve teslim takvimini en baştan planlamayı ilke edinir.',
    showcaseDescription: 'Konya’da planlı ve zamanında teslim konut projeleri',
  },
  {
    key: 'mavera', type: 'CONSTRUCTION_COMPANY', state: 'APPROVED', email: 'demo.mavera@example.com',
    companyName: 'Mavera İnşaat', firstName: 'Gökhan', lastName: 'Tekin', phone: '0500 000 31 02',
    taxNumber: '9000003102', licence: 'DEMO-YM-06-3102', city: 'Ankara', district: 'Çankaya',
    address: 'Çukurambar Mahallesi Demo Mavera Caddesi No: 12 Çankaya/Ankara',
    registered: '2026-08-26', submitted: '2026-08-27', reviewed: '2026-08-29',
    brand: { primary: '#3b2f63', accent: '#b8a1e3', mark: 'M', style: 'tower' },
    description:
      'Mavera İnşaat, Ankara’da rezidans ve karma kullanımlı yapılar üreten kurgusal bir demo inşaat firmasıdır. Yapılarında lobi, güvenlik ve kapalı otopark gibi ortak hizmetleri merkezde tutar.',
    showcaseDescription: 'Ankara’da rezidans ve ofis projeleri',
  },
  {
    key: 'natura', type: 'CONSTRUCTION_COMPANY', state: 'APPROVED', email: 'demo.natura@example.com',
    companyName: 'Natura Konut', firstName: 'Seda', lastName: 'Yıldız', phone: '0500 000 31 03',
    taxNumber: '9000003103', licence: 'DEMO-YM-42-3103', city: 'Konya', district: 'Selçuklu',
    address: 'Akademi Mahallesi Demo Natura Sokak No: 3 Selçuklu/Konya',
    registered: '2026-11-03', submitted: '2026-11-04', reviewed: '2026-11-06',
    brand: { primary: '#2e6f5e', accent: '#9fd3a8', mark: 'N', style: 'leaf' },
    description:
      'Natura Konut, yeşil alan oranı yüksek ve yürüyüş odaklı site projeleri planlayan kurgusal bir demo konut firmasıdır. Planlama aşamasındaki projelerinde alıcıları kat planı ve peyzaj kararlarına erken dönemde dahil eder.',
    showcaseDescription: 'Yeşil alan odaklı yeni nesil konut projeleri',
  },
  // ---- approved contractors (person: companyName stays null)
  {
    key: 'kerem', type: 'CONTRACTOR', state: 'APPROVED', email: 'demo.kerem.aydin@example.com',
    firstName: 'Kerem', lastName: 'Aydın', phone: '0500 000 41 01',
    taxNumber: '9000004101', licence: 'DEMO-YM-42-4101', city: 'Konya', district: 'Meram',
    address: 'Yaka Mahallesi Demo Vadi Yolu Sokak No: 9 Meram/Konya',
    registered: '2026-07-14', submitted: '2026-07-15', reviewed: '2026-07-17',
    brand: { primary: '#5a4632', accent: '#d9a066', mark: 'KA', style: 'roof' },
    description:
      'Kerem Aydın, Meram’da az katlı ve bahçeli konut blokları inşa eden kurgusal bir demo müteahhittir. Tamamlanan projelerinde teslim sonrası bir yıl boyunca ortak alan bakımını üstlenir.',
    showcaseDescription: 'Meram’da az katlı, bahçeli konut blokları',
  },
  {
    key: 'emre', type: 'CONTRACTOR', state: 'APPROVED', email: 'demo.emre.yalcin@example.com',
    firstName: 'Emre', lastName: 'Yalçın', phone: '0500 000 41 02',
    taxNumber: '9000004102', licence: 'DEMO-YM-07-4102', city: 'Antalya', district: 'Döşemealtı',
    address: 'Yeniköy Mahallesi Demo Ufuk Caddesi No: 15 Döşemealtı/Antalya',
    registered: '2026-09-02', submitted: '2026-09-03', reviewed: '2026-09-05',
    brand: { primary: '#0f5c7a', accent: '#7fd1d8', mark: 'EY', style: 'wave' },
    description:
      'Emre Yalçın, Antalya’da müstakil havuzlu villa projeleri üreten kurgusal bir demo müteahhittir. Villalarında doğal taş, geniş teras ve gölgelikli dış mekân kullanımına öncelik verir.',
    showcaseDescription: 'Antalya’da havuzlu, bahçeli villa projeleri',
  },
  {
    key: 'burak', type: 'CONTRACTOR', state: 'APPROVED', email: 'demo.burak.demir@example.com',
    firstName: 'Burak', lastName: 'Demir', phone: '0500 000 41 03',
    taxNumber: '9000004103', licence: 'DEMO-YM-35-4103', city: 'İzmir', district: 'Urla',
    address: 'Zeytinalanı Mahallesi Demo Zeytin Sokak No: 6 Urla/İzmir',
    registered: '2026-10-20', submitted: '2026-10-21', reviewed: '2026-10-23',
    brand: { primary: '#6b4f2a', accent: '#a7c957', mark: 'BD', style: 'olive' },
    description:
      'Burak Demir, İzmir Urla’da bahçe katlı konut ve modern villa projeleri geliştiren kurgusal bir demo müteahhittir. Ege mimarisine uygun açık renkli cephe ve gölgeli teras tasarımlarını tercih eder.',
    showcaseDescription: 'Urla’da Ege esintili bahçeli konutlar',
  },
  // ---- pending applications (one per type)
  {
    key: 'lale', type: 'AGENT', state: 'PENDING', email: 'demo.lale.emlak@example.com',
    companyName: 'Lale Gayrimenkul', firstName: 'Can', lastName: 'Erdem', phone: '0500 000 51 01',
    taxNumber: '9000005101', city: 'Konya', district: 'Selçuklu',
    address: 'Bosna Hersek Mahallesi Demo Lale Sokak No: 11 Selçuklu/Konya',
    registered: '2026-11-24', submitted: '2026-11-25',
    description: 'Selçuklu’da kiralık konut odaklı çalışmayı planlayan kurgusal bir demo emlak ofisi başvurusu.',
  },
  {
    key: 'okan', type: 'CONTRACTOR', state: 'PENDING', email: 'demo.okan.kilic@example.com',
    firstName: 'Okan', lastName: 'Kılıç', phone: '0500 000 51 02',
    taxNumber: '9000005102', licence: 'DEMO-YM-42-5102', city: 'Konya', district: 'Karatay',
    address: 'Akabe Mahallesi Demo Çınar Sokak No: 5 Karatay/Konya',
    registered: '2026-12-01', submitted: '2026-12-02',
    description: 'Karatay’da az katlı konut yapmayı planlayan kurgusal bir demo müteahhit başvurusu.',
  },
  {
    key: 'atlas', type: 'CONSTRUCTION_COMPANY', state: 'PENDING', email: 'demo.atlas.kule@example.com',
    companyName: 'Atlas Kule Yapı', firstName: 'Nazlı', lastName: 'Güneş', phone: '0500 000 51 03',
    taxNumber: '9000005103', licence: 'DEMO-YM-06-5103', city: 'Ankara', district: 'Çankaya',
    address: 'Kızılırmak Mahallesi Demo Kule Caddesi No: 2 Çankaya/Ankara',
    registered: '2026-12-06', submitted: '2026-12-07',
    description: 'Ankara’da ofis ve rezidans projeleri için kurgusal bir demo inşaat firması başvurusu.',
  },
  // ---- rejected applications (one per type)
  {
    key: 'pusula', type: 'AGENT', state: 'REJECTED', email: 'demo.pusula.emlak@example.com',
    companyName: 'Pusula Emlak', firstName: 'Tolga', lastName: 'Acar', phone: '0500 000 61 01',
    taxNumber: '9000006101', city: 'Konya', district: 'Meram',
    address: 'Alavardı Mahallesi Demo Pusula Sokak No: 8 Meram/Konya',
    registered: '2026-10-09', submitted: '2026-10-10', reviewed: '2026-10-13',
    rejectionReason: 'Taşınmaz ticareti yetki belgesindeki firma unvanı başvurudaki unvanla eşleşmiyor (demo red gerekçesi).',
    description: 'Meram’da emlak danışmanlığı için kurgusal bir demo başvuru.',
  },
  {
    key: 'serkan', type: 'CONTRACTOR', state: 'REJECTED', email: 'demo.serkan.uysal@example.com',
    firstName: 'Serkan', lastName: 'Uysal', phone: '0500 000 61 02',
    taxNumber: '9000006102', licence: 'DEMO-YM-42-6102', city: 'Konya', district: 'Selçuklu',
    address: 'Sancak Mahallesi Demo Kardelen Sokak No: 14 Selçuklu/Konya',
    registered: '2026-11-10', submitted: '2026-11-11', reviewed: '2026-11-14',
    rejectionReason: 'Yapı müteahhitliği yetki belgesi sorgulama çıktısının süresi dolmuş (demo red gerekçesi).',
    description: 'Selçuklu’da konut inşaatı için kurgusal bir demo müteahhit başvurusu.',
  },
  {
    key: 'kuzey', type: 'CONSTRUCTION_COMPANY', state: 'REJECTED', email: 'demo.kuzey.yapi@example.com',
    companyName: 'Kuzey Yapı Grubu', firstName: 'İrem', lastName: 'Polat', phone: '0500 000 61 03',
    taxNumber: '9000006103', licence: 'DEMO-YM-35-6103', city: 'İzmir', district: 'Bornova',
    address: 'Kazımdirik Mahallesi Demo Kuzey Caddesi No: 30 Bornova/İzmir',
    registered: '2026-11-17', submitted: '2026-11-18', reviewed: '2026-11-21',
    rejectionReason: 'İmza sirküleri yetkili kişi bilgisiyle uyumsuz (demo red gerekçesi).',
    description: 'İzmir’de konut projeleri için kurgusal bir demo inşaat firması başvurusu.',
  },
];

export const DEMO_EMAILS = [...INDIVIDUALS, ...PROFESSIONALS].map((u) => u.email);

// ---------------------------------------------------------------- places
// Catalog names (resolved to IDs at run time) and synthetic pins chosen
// inside the neighborhood. Pins are confirmed through the real
// PUT …/:id/location endpoint as MANUAL_PIN, never as a provider result.

// ---------------------------------------------------------------- projects

export const PROJECTS = [
  {
    key: 'arven-park', owner: 'arven', name: 'Arven Park Konutları', projectType: 'RESIDENTIAL_PROJECT',
    place: ['Konya', 'Selçuklu', 'Yazır'], pin: [37.959566, 32.504308],
    address: { addressKind: 'BUILDING', street: 'Demo Arven Park Caddesi', buildingNo: '2', siteName: 'Arven Park', postalCode: '42130' },
    constructionStatus: 'UNDER_CONSTRUCTION', startDate: '2025-09-01', deliveryDate: '2027-12-31', blockCount: 4,
    amenities: ['CLOSED_PARKING', 'SECURITY', 'PLAYGROUND', 'GREEN_AREA', 'ELEVATOR', 'SOCIAL_FACILITY', 'GYM'],
    created: '2026-07-26',
    shortDescription: 'Yazır’da 4 blok, 120 konutluk, kapalı otoparklı aile sitesi.',
    description:
      'Arven Park Konutları, Selçuklu Yazır’da dört blok ve toplam 120 konuttan oluşan bir site projesidir. Bloklar 10 katlı olarak planlanmış, zemin katlar bahçe kullanımlı tasarlanmıştır. Proje alanının ortasında çocuk oyun alanı, yürüyüş aksı ve sosyal tesis yer alır; araç trafiği kapalı otoparkla site altına alınmıştır.\n\nKaba inşaat A ve B bloklarda tamamlanmış, C ve D bloklarda devam etmektedir. 2+1, 3+1 ve 4+1 seçenekleri bulunan projede her blokta iki asansör planlanmıştır.\n\n' + DEMO_NOTE,
    units: [
      { name: '2+1 Daire', rooms: 2, livingRooms: 1, netAreaMinM2: 90, netAreaMaxM2: 100, grossAreaMinM2: 110, grossAreaMaxM2: 125, totalUnits: 40, availableUnits: 12, minPrice: 4250000, maxPrice: 4850000, description: 'Bahçe veya balkon cepheli, ebeveyn banyosuz 2+1.' },
      { name: '3+1 Daire', rooms: 3, livingRooms: 1, netAreaMinM2: 115, netAreaMaxM2: 135, grossAreaMinM2: 145, grossAreaMaxM2: 165, totalUnits: 60, availableUnits: 18, minPrice: 5750000, maxPrice: 6600000, description: 'Ebeveyn banyolu, iki balkonlu aile dairesi.' },
      { name: '4+1 Daire', rooms: 4, livingRooms: 1, netAreaMinM2: 155, netAreaMaxM2: 180, grossAreaMinM2: 185, grossAreaMaxM2: 220, totalUnits: 20, availableUnits: 5, minPrice: 8250000, maxPrice: 9400000, description: 'Üst katlarda, geniş salonlu ve çift banyolu 4+1.' },
    ],
    scenes: { variant: 'towers', floors: 10, blocks: 4, palette: 'warm', amenity: 'playground' },
  },
  {
    key: 'meram-vadi', owner: 'kerem', name: 'Meram Vadi Evleri', projectType: 'RESIDENTIAL_PROJECT',
    place: ['Konya', 'Meram', 'Yaka'], pin: [37.85452, 32.42206],
    address: { addressKind: 'BUILDING', street: 'Demo Vadi Yolu Sokak', buildingNo: '9', siteName: 'Meram Vadi Evleri', postalCode: '42090' },
    constructionStatus: 'COMPLETED', startDate: '2023-04-10', deliveryDate: '2025-06-30', blockCount: 6,
    amenities: ['OPEN_PARKING', 'SECURITY', 'GREEN_AREA', 'PLAYGROUND', 'WALKING_TRACK'],
    created: '2026-07-18',
    shortDescription: 'Meram Yaka’da 6 blok, 48 konutluk az katlı ve bahçeli site.',
    description:
      'Meram Vadi Evleri, Yaka’da altı adet dört katlı bloktan oluşan ve 2025 yazında teslim edilmiş bir konut sitesidir. Her katta iki daire bulunur; bu sayede daireler çift cepheli ve gün ışığı alan bir plana sahiptir.\n\nSite içinde açık otopark, yürüyüş yolu ve çocuk oyun alanı vardır. Teslim edilen projede kalan sınırlı sayıda 3+1 ve 4+1 daire satıştadır.\n\n' + DEMO_NOTE,
    units: [
      { name: '3+1 Daire', rooms: 3, livingRooms: 1, netAreaMinM2: 120, netAreaMaxM2: 130, grossAreaMinM2: 145, grossAreaMaxM2: 160, totalUnits: 24, availableUnits: 3, minPrice: 5200000, maxPrice: 5900000, description: 'Çift cepheli, geniş balkonlu 3+1.' },
      { name: '4+1 Daire', rooms: 4, livingRooms: 1, netAreaMinM2: 150, netAreaMaxM2: 165, grossAreaMinM2: 180, grossAreaMaxM2: 195, totalUnits: 24, availableUnits: 2, minPrice: 6100000, maxPrice: 6900000, description: 'Ebeveyn banyolu, iki balkonlu 4+1.' },
    ],
    scenes: { variant: 'lowrise', floors: 4, blocks: 6, palette: 'earth', amenity: 'walk' },
  },
  {
    key: 'natura-selcuklu', owner: 'natura', name: 'Natura Selçuklu', projectType: 'RESIDENTIAL_PROJECT',
    place: ['Konya', 'Selçuklu', 'Akademi'], pin: [38.00412, 32.51088],
    address: { addressKind: 'UNNUMBERED', street: 'Demo Natura Bulvarı', cadastralBlock: '41250', parcelNumber: '3', postalCode: '42150', addressNote: 'Proje alanı ada/parsel ile tanımlıdır; kapı numarası inşaat sonrası verilecektir (demo).' },
    constructionStatus: 'PLANNED', startDate: '2027-03-01', deliveryDate: '2029-06-30', blockCount: 3,
    amenities: ['CLOSED_PARKING', 'SECURITY', 'GREEN_AREA', 'WALKING_TRACK', 'PLAYGROUND', 'GYM', 'ELEVATOR'],
    created: '2026-11-08',
    shortDescription: 'Akademi’de 3 blok, 96 konutluk, yeşil alan odaklı yeni proje.',
    description:
      'Natura Selçuklu, Akademi Mahallesi’nde planlama aşamasındaki üç bloklu bir konut projesidir. Toplam 96 konutun yer alacağı projede parsel alanının büyük bölümü peyzaja ayrılmış, bloklar 8 kat olarak tasarlanmıştır.\n\nRuhsat ve uygulama projesi süreçleri devam etmektedir; kat planları ve fiyatlar ön satış amaçlıdır ve değişebilir.\n\n' + DEMO_NOTE,
    units: [
      { name: '1+1 Daire', rooms: 1, livingRooms: 1, netAreaMinM2: 55, netAreaMaxM2: 62, grossAreaMinM2: 70, grossAreaMaxM2: 78, totalUnits: 24, availableUnits: 20, minPrice: 2650000, maxPrice: 2900000, description: 'Öğrenci ve genç profesyoneller için kompakt plan.' },
      { name: '2+1 Daire', rooms: 2, livingRooms: 1, netAreaMinM2: 88, netAreaMaxM2: 98, grossAreaMinM2: 108, grossAreaMaxM2: 120, totalUnits: 48, availableUnits: 41, minPrice: 3900000, maxPrice: 4400000, description: 'Balkonlu, açık mutfaklı 2+1.' },
      { name: '3+1 Daire', rooms: 3, livingRooms: 1, netAreaMinM2: 118, netAreaMaxM2: 130, grossAreaMinM2: 145, grossAreaMaxM2: 158, totalUnits: 24, availableUnits: 22, minPrice: 5300000, maxPrice: 5900000, description: 'Ebeveyn banyolu, peyzaj cepheli 3+1.' },
    ],
    scenes: { variant: 'towers', floors: 8, blocks: 3, palette: 'green', amenity: 'walk' },
  },
  {
    key: 'mavera-residence', owner: 'mavera', name: 'Mavera Residence', projectType: 'RESIDENCE',
    place: ['Ankara', 'Çankaya', 'Çukurambar'], pin: [39.90874, 32.80652],
    address: { addressKind: 'BUILDING', street: 'Demo Mavera Caddesi', buildingNo: '14', siteName: 'Mavera Residence', postalCode: '06530' },
    constructionStatus: 'UNDER_CONSTRUCTION', startDate: '2025-05-15', deliveryDate: '2027-09-30', blockCount: 2,
    amenities: ['CLOSED_PARKING', 'SECURITY', 'GYM', 'SWIMMING_POOL', 'ELEVATOR', 'SOCIAL_FACILITY'],
    created: '2026-09-01',
    shortDescription: 'Çukurambar’da 2 kule, 80 rezidans; kapalı havuz ve fitness.',
    description:
      'Mavera Residence, Çankaya Çukurambar’da iki kuleden oluşan 80 daireli bir rezidans projesidir. 18 katlı kulelerde lobi, 7/24 güvenlik, kapalı yüzme havuzu ve fitness salonu ortak kullanım alanı olarak planlanmıştır.\n\nKuleler arasında peyzajlı bir avlu ve misafir otoparkı yer alır. Kaba inşaat sürmekte olup teslim 2027 sonbaharı olarak öngörülmektedir.\n\n' + DEMO_NOTE,
    units: [
      { name: '1+1 Rezidans', rooms: 1, livingRooms: 1, netAreaMinM2: 58, netAreaMaxM2: 66, grossAreaMinM2: 75, grossAreaMaxM2: 84, totalUnits: 32, availableUnits: 9, minPrice: 5400000, maxPrice: 6100000, description: 'Açık mutfaklı, Fransız balkonlu 1+1.' },
      { name: '2+1 Rezidans', rooms: 2, livingRooms: 1, netAreaMinM2: 92, netAreaMaxM2: 105, grossAreaMinM2: 118, grossAreaMaxM2: 132, totalUnits: 36, availableUnits: 14, minPrice: 8200000, maxPrice: 9300000, description: 'Köşe cepheli, geniş salonlu 2+1.' },
      { name: '3+1 Rezidans', rooms: 3, livingRooms: 1, netAreaMinM2: 135, netAreaMaxM2: 150, grossAreaMinM2: 170, grossAreaMaxM2: 188, totalUnits: 12, availableUnits: 5, minPrice: 11900000, maxPrice: 13500000, description: 'Üst katlarda, şehir manzaralı 3+1.' },
    ],
    scenes: { variant: 'residence', floors: 18, blocks: 2, palette: 'cool', amenity: 'indoorpool' },
  },
  {
    key: 'mavi-ufuk', owner: 'emre', name: 'Mavi Ufuk Villaları', projectType: 'VILLA_PROJECT',
    place: ['Antalya', 'Döşemealtı', 'Yeniköy'], pin: [37.02618, 30.62874],
    address: { addressKind: 'BUILDING', street: 'Demo Ufuk Caddesi', buildingNo: '15', siteName: 'Mavi Ufuk Villaları', postalCode: '07190' },
    constructionStatus: 'COMPLETED', startDate: '2023-10-01', deliveryDate: '2025-08-31', blockCount: 18,
    amenities: ['SWIMMING_POOL', 'SECURITY', 'GREEN_AREA', 'OPEN_PARKING', 'WALKING_TRACK'],
    created: '2026-09-08',
    shortDescription: 'Döşemealtı’nda 18 müstakil, özel havuzlu villa.',
    description:
      'Mavi Ufuk Villaları, Döşemealtı Yeniköy’de 18 müstakil villadan oluşan ve 2025’te teslim edilmiş bir villa projesidir. Her villa ayrı bir yapı olarak konumlanmış (blok sayısı villa adedini gösterir), özel havuz, bahçe ve iki araçlık açık otopark içerir.\n\nSite girişinde güvenlik kulübesi ve villalar arasında yürüyüş yolu bulunur. Kalan villalar anahtar teslim satıştadır.\n\n' + DEMO_NOTE,
    units: [
      { name: '4+1 Villa', rooms: 4, livingRooms: 1, netAreaMinM2: 230, netAreaMaxM2: 245, grossAreaMinM2: 270, grossAreaMaxM2: 290, totalUnits: 12, availableUnits: 3, minPrice: 16900000, maxPrice: 17900000, description: 'Özel havuzlu, iki katlı, bahçeli villa.' },
      { name: '5+1 Villa', rooms: 5, livingRooms: 1, netAreaMinM2: 290, netAreaMaxM2: 310, grossAreaMinM2: 330, grossAreaMaxM2: 355, totalUnits: 6, availableUnits: 1, minPrice: 21500000, maxPrice: 23000000, description: 'Bodrum katlı, geniş teraslı 5+1 villa.' },
    ],
    scenes: { variant: 'villas', floors: 2, blocks: 18, palette: 'med', amenity: 'pool' },
  },
  {
    key: 'ege-bahce', owner: 'burak', name: 'Ege Bahçe Konutları', projectType: 'RESIDENTIAL_PROJECT',
    place: ['İzmir', 'Urla', 'Zeytinalanı'], pin: [38.368133, 26.840919],
    address: { addressKind: 'UNNUMBERED', street: 'Demo Zeytin Sokak', cadastralBlock: '1188', parcelNumber: '7', postalCode: '35445', addressNote: 'Proje alanı ada/parsel ile tanımlıdır; kapı numarası inşaat sonrası verilecektir (demo).' },
    constructionStatus: 'PLANNED', startDate: '2027-04-01', deliveryDate: '2029-03-31', blockCount: 4,
    amenities: ['OPEN_PARKING', 'CLOSED_PARKING', 'SWIMMING_POOL', 'GREEN_AREA', 'PLAYGROUND', 'WALKING_TRACK'],
    created: '2026-10-26',
    shortDescription: 'Urla’da 4 blok, 72 konutluk, bahçe katlı Ege sitesi.',
    description:
      'Ege Bahçe Konutları, Urla Zeytinalanı’nda planlama aşamasındaki dört bloklu bir site projesidir. Beş katlı blokların zemin katları özel bahçeli, üst katları dubleks olarak tasarlanmıştır.\n\nSite ortasında açık yüzme havuzu, zeytin ağaçlarıyla peyzajlanmış bir yürüyüş parkuru ve çocuk oyun alanı planlanmıştır. Fiyatlar ön satış amaçlıdır.\n\n' + DEMO_NOTE,
    units: [
      { name: '2+1 Bahçe Katı', rooms: 2, livingRooms: 1, netAreaMinM2: 85, netAreaMaxM2: 95, grossAreaMinM2: 105, grossAreaMaxM2: 118, totalUnits: 36, availableUnits: 33, minPrice: 5100000, maxPrice: 5800000, description: 'Zemin katta, özel bahçeli 2+1.' },
      { name: '3+1 Daire', rooms: 3, livingRooms: 1, netAreaMinM2: 115, netAreaMaxM2: 128, grossAreaMinM2: 140, grossAreaMaxM2: 155, totalUnits: 28, availableUnits: 26, minPrice: 6900000, maxPrice: 7800000, description: 'Geniş teraslı 3+1.' },
      { name: '4+1 Dubleks', rooms: 4, livingRooms: 1, netAreaMinM2: 160, netAreaMaxM2: 175, grossAreaMinM2: 195, grossAreaMaxM2: 215, totalUnits: 8, availableUnits: 8, minPrice: 9900000, maxPrice: 10800000, description: 'Çatı teraslı, iki katlı dubleks.' },
    ],
    scenes: { variant: 'lowrise', floors: 5, blocks: 4, palette: 'aegean', amenity: 'pool' },
  },
];

// ---------------------------------------------------------------- listings
// owner: a user key. seller is derived from the owner's role.
// project: links a DEVELOPER listing to its own project (same profile).

const building = (street, buildingNo, postalCode, extra = {}) => ({
  addressKind: 'BUILDING', street, buildingNo, postalCode, ...extra,
});

export const LISTINGS = [
  // ---- satılık daire
  {
    key: 'yazir-3-1', owner: 'meridyen', listingType: 'SALE', propertyType: 'APARTMENT',
    title: 'Yazır’da Site İçerisinde Ferah 3+1 Satılık Daire', price: 4850000, gross: 155, net: 135,
    rooms: 3, livingRooms: 1, buildingAge: 6, floor: 4, totalFloors: 8, heatingType: 'COMBI',
    hasBalcony: true, hasElevator: true, hasParking: true, isFurnished: false, inSite: true,
    place: ['Konya', 'Selçuklu', 'Yazır'], pin: [37.96684, 32.51051],
    address: building('Demo Lale Sokak', '12', '42130', { siteName: 'Yazır Park Evleri', blockName: 'B', siteHasMultipleBlocks: true }),
    created: '2026-07-09', scenes: ['aptExterior:warm', 'living:cream', 'kitchen:white'],
    description:
      'Yazır’da, güvenlikli ve çocuk oyun alanı bulunan bir sitenin B blok 4. katında yer alan 3+1 daire satılıktır. Salon ve mutfak güney-batı cephesine bakar; salonun önünde kapalı balkon, mutfakta ikinci bir hizmet balkonu bulunur.\n\nDaire 135 m² net kullanım alanına sahiptir. Ebeveyn yatak odasında banyo vardır, diğer iki oda birbirine yakın konumdadır. Sitede kapalı otopark ve iki asansör mevcuttur. Kombi ile ısınmaktadır.',
  },
  {
    key: 'sancak-2-1', owner: 'zeynep', listingType: 'SALE', propertyType: 'APARTMENT',
    title: 'Sancak’ta Güney Cepheli 2+1 Satılık Daire', price: 3450000, gross: 110, net: 92,
    rooms: 2, livingRooms: 1, buildingAge: 11, floor: 2, totalFloors: 5, heatingType: 'COMBI',
    hasBalcony: true, hasElevator: true, hasParking: false, isFurnished: false, inSite: false,
    place: ['Konya', 'Selçuklu', 'Sancak'], pin: [37.958076, 32.524032],
    address: building('Demo Menekşe Sokak', '7', '42250', { buildingName: 'Demo Güneş Apartmanı' }),
    created: '2026-07-16', scenes: ['aptExterior:sand', 'living:sage', 'bedroom:blue'],
    description:
      'Sancak Mahallesi’nde, 5 katlı apartmanın 2. katındaki 2+1 dairemi sahibinden satıyorum. Güney cepheli olduğu için gün boyu güneş alır; salon balkonu sokağa değil, arka bahçeye bakar.\n\nMutfak ve banyo 2024 yılında yenilendi. Binada asansör var, otopark ise sokak üzerindedir. Daire boş olup tapu devri için hazırdır.',
  },
  {
    key: 'meram-4-1', owner: 'kerem', project: 'meram-vadi', listingType: 'SALE', propertyType: 'APARTMENT',
    title: 'Meram’da Geniş Balkonlu 4+1 Satılık Daire', price: 6250000, gross: 185, net: 155,
    rooms: 4, livingRooms: 1, buildingAge: 1, floor: 3, totalFloors: 4, heatingType: 'COMBI',
    hasBalcony: true, hasElevator: true, hasParking: true, isFurnished: false, inSite: true,
    place: ['Konya', 'Meram', 'Yaka'], pin: [37.85471, 32.42241],
    address: building('Demo Vadi Yolu Sokak', '9', '42090', { siteName: 'Meram Vadi Evleri', blockName: 'C' }),
    created: '2026-07-28', scenes: ['lowriseExterior:earth', 'living:walnut', 'balcony:earth'],
    description:
      'Meram Vadi Evleri C blok 3. katta, 2025’te teslim edilmiş projeden 4+1 daire. Salonun önünde yaklaşık 14 m² geniş balkon bulunur ve vadi tarafına açılır.\n\nDairede ebeveyn banyosu, ankastre mutfak ve vestiyer vardır. Site içinde açık otopark, yürüyüş yolu ve çocuk oyun alanı mevcuttur. Müteahhit satışıdır; tapu ve iskân hazırdır.',
  },
  // ---- kiralık daire
  {
    key: 'bosna-1-1', owner: 'ardic', listingType: 'RENT', propertyType: 'APARTMENT',
    title: 'Bosna Hersek’te Eşyalı 1+1 Kiralık Daire', price: 16500, gross: 65, net: 52,
    rooms: 1, livingRooms: 1, buildingAge: 4, floor: 3, totalFloors: 6, heatingType: 'COMBI',
    hasBalcony: true, hasElevator: true, hasParking: false, isFurnished: true, inSite: false,
    place: ['Konya', 'Selçuklu', 'Bosna Hersek'], pin: [38.009909, 32.528556],
    address: building('Demo Karanfil Sokak', '23', '42250', { buildingName: 'Demo Lavanta Apartmanı' }),
    created: '2026-08-21', scenes: ['aptExterior:cool', 'studio:mint', 'kitchen:oak'],
    description:
      'Bosna Hersek’te, 4 yaşındaki binanın 3. katında eşyalı 1+1 daire kiralıktır. Yatak, gardırop, koltuk takımı, yemek masası ile buzdolabı, çamaşır makinesi ve bulaşık makinesi dairede bulunmaktadır.\n\nTek kişi veya çiftler için uygundur. Aidat kiraya dahil değildir; depozito iki kira bedelidir. Demirbaş listesi sözleşmeye eklenir.',
  },
  {
    key: 'selcuklu-3-1-kira', owner: 'mert', listingType: 'RENT', propertyType: 'APARTMENT',
    title: 'Selçuklu’da Aileye Uygun 3+1 Kiralık Daire', price: 24000, gross: 140, net: 120,
    rooms: 3, livingRooms: 1, buildingAge: 9, floor: 5, totalFloors: 7, heatingType: 'CENTRAL',
    hasBalcony: true, hasElevator: true, hasParking: true, isFurnished: false, inSite: true,
    place: ['Konya', 'Selçuklu', 'Feritpaşa'], pin: [37.886006, 32.4912],
    address: building('Demo Akasya Sokak', '5', '42110', { siteName: 'Demo Feritpaşa Konakları', blockName: 'A', siteHasMultipleBlocks: true }),
    created: '2026-08-30', scenes: ['aptExterior:stone', 'living:grey', 'bedroom:sand'],
    description:
      'Feritpaşa’da site içindeki A blok 5. katta bulunan 3+1 dairemizi kiraya veriyoruz. Merkezi ısıtma sistemli binada asansör ve kapalı otopark vardır; dairenin bir otopark yeri bulunmaktadır.\n\nOdalar geniş ve aydınlıktır, salonun yanında kapalı balkon vardır. Evcil hayvan konusunda görüşmeye açığız. Daire boş ve temizlenmiş olarak teslim edilecektir.',
  },
  {
    key: 'karatay-2-1-kira', owner: 'vadi', listingType: 'RENT', propertyType: 'APARTMENT',
    title: 'Karatay’da Yenilenmiş 2+1 Kiralık Daire', price: 18500, gross: 105, net: 88,
    rooms: 2, livingRooms: 1, buildingAge: 18, floor: 1, totalFloors: 4, heatingType: 'COMBI',
    hasBalcony: true, hasElevator: false, hasParking: false, isFurnished: false, inSite: false,
    place: ['Konya', 'Karatay', 'Fetih'], pin: [37.873757, 32.540075],
    address: building('Demo Gül Sokak', '16', '42030'),
    created: '2026-09-22', scenes: ['aptExterior:brick', 'living:white', 'kitchen:green'],
    description:
      'Fetih Mahallesi’nde 4 katlı binanın 1. katında, baştan sona yenilenmiş 2+1 daire kiralıktır. Laminat parke, mutfak dolapları, banyo ve iç kapılar 2026 yılında değiştirildi; elektrik tesisatı yenilendi.\n\nDaire kombi ile ısınır. Binada asansör bulunmamaktadır. Okula ve toplu taşıma hattına yürüme mesafesindedir; kesin süreler için yerinde görmenizi öneririz.',
  },
  // ---- müstakil ev
  {
    key: 'meram-mustakil', owner: 'vadi', listingType: 'SALE', propertyType: 'HOUSE',
    title: 'Meram’da Bahçeli 4+1 Müstakil Ev', price: 8750000, gross: 220, net: 185,
    rooms: 4, livingRooms: 1, buildingAge: 12, floor: 0, totalFloors: 2, heatingType: 'FLOOR_HEATING',
    hasBalcony: true, hasElevator: false, hasParking: true, isFurnished: false, inSite: false,
    place: ['Konya', 'Meram', 'Köyceğiz'], pin: [37.866529, 32.422396],
    address: building('Demo Ihlamur Sokak', '3', '42090'),
    created: '2026-10-02', scenes: ['house:cream', 'garden:lush', 'living:warm'],
    description:
      'Meram Köyceğiz’de yaklaşık 450 m² arsa içinde, iki katlı ve 4+1 müstakil ev satılıktır. Giriş katında salon, mutfak ve bir yatak odası; üst katta üç yatak odası ve geniş bir balkon bulunur.\n\nBahçede meyve ağaçları, kamelya ve iki araçlık kapalı garaj vardır. Ev yerden ısıtmalıdır. Tapu müstakil tapudur.',
  },
  {
    key: 'karatay-mustakil', owner: 'selin', listingType: 'SALE', propertyType: 'HOUSE',
    title: 'Karatay’da Geniş Bahçeli 3+1 Müstakil Ev', price: 5900000, gross: 165, net: 140,
    rooms: 3, livingRooms: 1, buildingAge: 15, floor: 0, totalFloors: 1, heatingType: 'COMBI',
    hasBalcony: false, hasElevator: false, hasParking: true, isFurnished: false, inSite: false,
    place: ['Konya', 'Karatay', 'Akabe'], pin: [37.864297, 32.535717],
    address: building('Demo Kayısı Sokak', '27', '42020'),
    created: '2026-10-11', scenes: ['house:terracotta', 'garden:orchard', 'kitchen:cream'],
    description:
      'Akabe Mahallesi’nde, tek katlı 3+1 müstakil evimizi satıyoruz. Ev yaklaşık 600 m² arsa üzerinde olup geniş bir sebze bahçesi ve meyve ağaçları vardır.\n\nÇatı 2023 yılında yenilendi, ev kombi ile ısınıyor. Bahçe içinde iki araçlık açık otopark alanı bulunuyor. Sakin bir sokakta, aile yaşamına uygun bir evdir.',
  },
  {
    key: 'selcuklu-mustakil', owner: 'meridyen', listingType: 'SALE', propertyType: 'HOUSE',
    title: 'Selçuklu’da İki Katlı Müstakil Ev', price: 9500000, gross: 240, net: 205,
    rooms: 5, livingRooms: 1, buildingAge: 7, floor: 0, totalFloors: 2, heatingType: 'COMBI',
    hasBalcony: true, hasElevator: false, hasParking: true, isFurnished: false, inSite: false,
    place: ['Konya', 'Selçuklu', 'Sille'], pin: [37.92684, 32.41913],
    address: building('Demo Badem Sokak', '8', '42170'),
    created: '2026-07-31', scenes: ['house:stone', 'garden:terrace', 'bedroom:cream'],
    description:
      'Sille’de, vadi manzaralı yamaçta konumlanmış iki katlı müstakil ev. Zemin katta salon, açık mutfak, misafir odası ve WC; üst katta dört yatak odası ve iki banyo bulunur.\n\nÜst kat yatak odalarının önünde boydan boya balkon vardır. Bahçe teraslı olarak düzenlenmiş, kapalı otopark mevcuttur. Kombi ile ısınmaktadır.',
  },
  // ---- villa
  {
    key: 'meram-villa', owner: 'ardic', listingType: 'SALE', propertyType: 'VILLA',
    title: 'Meram’da Özel Havuzlu 5+1 Villa', price: 19500000, gross: 350, net: 300,
    rooms: 5, livingRooms: 1, buildingAge: 3, floor: 0, totalFloors: 3, heatingType: 'FLOOR_HEATING',
    hasBalcony: true, hasElevator: false, hasParking: true, isFurnished: false, inSite: false,
    place: ['Konya', 'Meram', 'Harmancık'], pin: [37.827524, 32.457764],
    address: building('Demo Servi Sokak', '1', '42010'),
    created: '2026-08-24', scenes: ['villa:white', 'pool:hills', 'living:luxe'],
    description:
      'Meram Harmancık’ta, 3 yaşında, bodrum + zemin + 1 kattan oluşan 5+1 villa. 900 m² arsa içinde özel yüzme havuzu, bahçe aydınlatması ve otomatik sulama sistemi bulunur.\n\nZemin katta çift yükseklikte salon ve açık mutfak, üst katta ebeveyn süiti dahil dört yatak odası yer alır. Bodrum katta oyun odası ve teknik hacim vardır. Yerden ısıtma sistemlidir.',
  },
  {
    key: 'antalya-villa', owner: 'emre', project: 'mavi-ufuk', listingType: 'SALE', propertyType: 'VILLA',
    title: 'Antalya’da Bahçeli 4+1 Villa', price: 17250000, gross: 280, net: 238,
    rooms: 4, livingRooms: 1, buildingAge: 1, floor: 0, totalFloors: 2, heatingType: 'FLOOR_HEATING',
    hasBalcony: true, hasElevator: false, hasParking: true, isFurnished: false, inSite: true,
    place: ['Antalya', 'Döşemealtı', 'Yeniköy'], pin: [37.02655, 30.62918],
    address: building('Demo Ufuk Caddesi', '15', '07190', { siteName: 'Mavi Ufuk Villaları', blockName: 'Villa 7' }),
    created: '2026-09-12', scenes: ['villa:med', 'pool:palm', 'living:light'],
    description:
      'Mavi Ufuk Villaları içindeki 7 numaralı villa, müteahhitten anahtar teslim satılıktır. İki katlı villada zemin katta salon, mutfak ve misafir odası; üst katta ebeveyn banyolu yatak odası dahil üç oda bulunur.\n\nÖzel havuz ve çim bahçe, salonun cam cephesiyle bütünleşir. Site içinde güvenlik ve yürüyüş yolu mevcuttur.',
  },
  {
    key: 'izmir-villa', owner: 'burak', listingType: 'SALE', propertyType: 'VILLA',
    title: 'İzmir’de Modern Tasarımlı 4+1 Villa', price: 15800000, gross: 260, net: 220,
    rooms: 4, livingRooms: 1, buildingAge: 2, floor: 0, totalFloors: 2, heatingType: 'OTHER',
    hasBalcony: true, hasElevator: false, hasParking: true, isFurnished: false, inSite: false,
    place: ['İzmir', 'Urla', 'Kalabak'], pin: [38.352543, 26.820158],
    address: building('Demo Defne Sokak', '4', '35441'),
    created: '2026-11-02', scenes: ['villa:aegean', 'pool:olive', 'kitchen:luxe'],
    description:
      'Urla Kalabak’ta, sade çizgili modern mimariyle tasarlanmış iki katlı 4+1 villa. Isıtma ve soğutma ısı pompası ile sağlanır; çatıda güneş paneli altyapısı hazırdır.\n\nAçık plan salon-mutfak bahçeye ve havuza açılır. Üst katta ebeveyn süiti dahil üç yatak odası ve teras bulunur. Bahçede zeytin ağaçları korunmuştur.',
  },
  // ---- arsa (no building fields)
  {
    key: 'karatay-arsa', owner: 'mert', listingType: 'SALE', propertyType: 'LAND',
    title: 'Karatay’da Yatırımlık Satılık Arsa', price: 3850000, gross: 600,
    place: ['Konya', 'Karatay', 'Akabe'], pin: [37.86655, 32.535717],
    address: { addressKind: 'PARCEL', cadastralBlock: '22301', parcelNumber: '14', postalCode: '42020' },
    created: '2026-11-12', scenes: ['land:wheat', 'landAerial:a', 'landSign:a'],
    description:
      'Akabe Mahallesi’nde, imar planı içinde konut alanında kalan 600 m² arsa satılıktır. Parsel yola cepheli ve düz bir topoğrafyaya sahiptir.\n\nİmar durumu ve emsal bilgisi belediyeden güncel olarak teyit edilmelidir. Tapu tek ve hissesizdir. Yatırım amaçlı değerlendirmeye uygundur.',
  },
  {
    key: 'meram-arsa', owner: 'selin', listingType: 'SALE', propertyType: 'LAND',
    title: 'Meram’da Geniş Satılık Arsa', price: 6200000, gross: 850,
    place: ['Konya', 'Meram', 'Ali Ulvi Kurucu'], pin: [37.740257, 32.559517],
    address: { addressKind: 'PARCEL', cadastralBlock: '18842', parcelNumber: '6', postalCode: '42200' },
    created: '2026-11-19', scenes: ['land:meadow', 'landAerial:b', 'landSign:b'],
    description:
      'Meram Ali Ulvi Kurucu Mahallesi’nde 850 m² arsa. İki yönden yola cepheli olup köşe parsel konumundadır.\n\nParsel üzerinde yapı bulunmamaktadır; çevre duvarı yoktur. İmar ve yapılaşma koşulları alıcı tarafından belediyeden doğrulanmalıdır. Hissesiz, tek tapudur.',
  },
  {
    key: 'selcuklu-arsa', owner: 'arven', listingType: 'SALE', propertyType: 'LAND',
    title: 'Selçuklu’da Satılık Arsa', price: 4100000, gross: 450,
    place: ['Konya', 'Selçuklu', 'Akademi'], pin: [38.00121, 32.51544],
    address: { addressKind: 'PARCEL', cadastralBlock: '41262', parcelNumber: '9', postalCode: '42150' },
    created: '2026-08-05', scenes: ['land:dry', 'landAerial:c', 'landSign:c'],
    description:
      'Akademi Mahallesi’nde 450 m² konut imarlı arsa, firmamız portföyünden satılıktır. Parsel dikdörtgen formda ve düz zeminlidir.\n\nArsa, firmamızın planladığı projelerden bağımsızdır. Güncel imar durumu ve yapılaşma şartları belediyeden teyit edilmelidir.',
  },
  // ---- işyeri
  {
    key: 'selcuklu-ofis', owner: 'ardic', listingType: 'RENT', propertyType: 'WORKPLACE',
    title: 'Selçuklu’da Merkezi Konumda Kiralık Ofis', price: 22000, gross: 85, net: 72,
    rooms: 2, livingRooms: 1, buildingAge: 8, floor: 6, totalFloors: 12, heatingType: 'CENTRAL',
    hasBalcony: false, hasElevator: true, hasParking: true, isFurnished: false, inSite: false,
    place: ['Konya', 'Selçuklu', 'Feritpaşa'], pin: [37.89058, 32.48917],
    address: building('Demo Ticaret Caddesi', '41', '42110', { buildingName: 'Demo Feritpaşa İş Merkezi' }),
    created: '2026-09-28', scenes: ['officeTower:glass', 'office:open', 'meeting:wood'],
    description:
      'Feritpaşa’da 12 katlı iş merkezinin 6. katında 85 m² ofis kiralıktır. Ofis bir yönetici odası, bir çalışma odası ve açık ofis alanından oluşur; mutfak nişi ve WC ofis içindedir.\n\nBinada iki asansör, kapalı otopark ve görevli bulunur. Merkezi ısıtma giderleri aidata dahildir. Kurumsal kiracıya uygundur.',
  },
  {
    key: 'karatay-dukkan', owner: 'zeynep', listingType: 'SALE', propertyType: 'WORKPLACE',
    title: 'Karatay’da Cadde Üzeri Satılık Dükkan', price: 5750000, gross: 120, net: 108,
    rooms: 1, livingRooms: 0, buildingAge: 20, floor: 0, totalFloors: 4, heatingType: 'NONE',
    hasBalcony: false, hasElevator: false, hasParking: false, isFurnished: false, inSite: false,
    place: ['Konya', 'Karatay', 'Aziziye'], pin: [37.87112, 32.50418],
    address: building('Demo Çarşı Caddesi', '58', '42030'),
    created: '2026-11-26', scenes: ['shop:corner', 'shopInterior:empty', 'street:shop'],
    description:
      'Aziziye Mahallesi’nde, yaya trafiği yoğun bir cadde üzerinde 120 m² dükkan satılıktır. Zemin kat 85 m², asma kat 35 m² olarak kullanılmaktadır; cadde cephesi yaklaşık 7 metredir.\n\nDükkan şu an boştur, vitrin camları ve elektrik panosu yenilenmiştir. Isıtma sistemi bulunmamaktadır, kullanıcıya göre klima ile çözülebilir.',
  },
  {
    key: 'ankara-ofis', owner: 'mavera', listingType: 'RENT', propertyType: 'WORKPLACE',
    title: 'Ankara’da Modern Kiralık Ofis', price: 32000, gross: 110, net: 95,
    rooms: 3, livingRooms: 1, buildingAge: 3, floor: 9, totalFloors: 16, heatingType: 'CENTRAL',
    hasBalcony: false, hasElevator: true, hasParking: true, isFurnished: true, inSite: false,
    place: ['Ankara', 'Çankaya', 'Kızılırmak'], pin: [39.91089, 32.81395],
    address: building('Demo Eskişehir Yolu Sokak', '6', '06530', { buildingName: 'Demo Mavera Plaza' }),
    created: '2026-10-15', scenes: ['officeTower:blue', 'office:modern', 'meeting:glass'],
    description:
      'Kızılırmak Mahallesi’nde, 3 yıllık plaza binasının 9. katında 110 m² mobilyalı ofis kiralıktır. Ofiste iki yönetici odası, bir toplantı odası ve açık çalışma alanı bulunur.\n\nBinada 7/24 güvenlik, kartlı geçiş ve kapalı otopark vardır. Ofis firmamızın kendi binasında olup Mavera Residence projesinden bağımsızdır.',
  },
];

// ---------------------------------------------------------------- favourites
export const FAVORITES = {
  zeynep: { listings: ['yazir-3-1', 'meram-villa', 'selcuklu-ofis'], projects: ['arven-park', 'meram-vadi', 'mavi-ufuk'] },
  mert: { listings: ['meram-mustakil', 'bosna-1-1', 'izmir-villa'], projects: ['mavera-residence', 'natura-selcuklu', 'ege-bahce'] },
  selin: { listings: ['sancak-2-1', 'karatay-2-1-kira', 'antalya-villa'], projects: ['arven-park', 'mavi-ufuk', 'ege-bahce'] },
};

// Showcases: agents pick listings; developers pick projects and listings.
export const SHOWCASES = {
  meridyen: { listings: ['yazir-3-1', 'selcuklu-mustakil'] },
  ardic: { listings: ['meram-villa', 'bosna-1-1', 'selcuklu-ofis'] },
  vadi: { listings: ['meram-mustakil', 'karatay-2-1-kira'] },
  arven: { projects: ['arven-park'], listings: ['selcuklu-arsa'] },
  mavera: { projects: ['mavera-residence'], listings: ['ankara-ofis'] },
  natura: { projects: ['natura-selcuklu'] },
  kerem: { projects: ['meram-vadi'], listings: ['meram-4-1'] },
  emre: { projects: ['mavi-ufuk'], listings: ['antalya-villa'] },
  burak: { projects: ['ege-bahce'], listings: ['izmir-villa'] },
};

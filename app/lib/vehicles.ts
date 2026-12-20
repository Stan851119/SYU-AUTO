export type Vehicle = { make: string; model: string };
export const popular = ["Mercedes-Benz","BMW","Audi","Volkswagen","Toyota","Tesla","Opel","Peugeot"];

// Seed suggestions, extended from the inventory. No listing counts are seeded.
const seed = `Abarth:500,595,695
Acura:MDX,RDX
Alfa Romeo:147,156,159,Giulia,Giulietta,Stelvio,Tonale,MiTo
Alpine:A110
Aston Martin:DB11,Vantage,DBX
Audi:A1,A2,A3,A4,A5,A6,A7,A8,Q2,Q3,Q4 e-tron,Q5,Q6 e-tron,Q7,Q8,TT,e-tron,R8,S3,S4,S5,S6,S8,RS3,RS4,RS5,RS6,RS7
Bentley:Continental GT,Bentayga,Flying Spur
BMW:Серия 1,Серия 2,Серия 3,Серия 4,Серия 5,Серия 6,Серия 7,Серия 8,X1,X2,X3,X4,X5,X6,X7,XM,Z3,Z4,i3,i4,i5,i7,i8,iX,iX1,iX2,iX3,M2,M3,M4,M5,M6,M8
BYD:Atto 3,Dolphin,Seal,Seal U,Han,Tang,Seagull
Cadillac:Escalade,CTS
Chevrolet:Aveo,Captiva,Cruze,Lacetti,Spark,Corvette,Camaro,Volt
Chrysler:300C,Voyager,Pacifica
Citroën:C1,C2,C3,C4,C5,C6,C3 Aircross,C5 Aircross,Berlingo,Xsara,Saxo,Jumper,Jumpy
Cupra:Born,Formentor,Leon,Ateca,Tavascan
Dacia:Logan,Duster,Sandero,Spring,Jogger,Lodgy,Dokker
Daewoo:Matiz,Lanos
Daihatsu:Terios,Sirion
Dodge:Ram,Charger,Challenger,Journey,Durango
DS:DS 3,DS 4,DS 7,DS 9
Fiat:500,500L,500X,Panda,Punto,Grande Punto,Tipo,Bravo,Stilo,Doblo,Ducato
Ford:Fiesta,Focus,Mondeo,Fusion,Ka,Puma,Kuga,Mustang,Mustang Mach-E,Explorer,Edge,Galaxy,S-Max,C-Max,Ranger,Transit,Tourneo
Geely:Coolray,Atlas
Great Wall:Hover,Steed,Voleex
Honda:Civic,Accord,Jazz,CR-V,HR-V,FR-V,Insight,Prelude
Hyundai:i10,i20,i30,i40,Accent,Elantra,Getz,Kona,Tucson,Santa Fe,ix35,ix20,Ioniq,Ioniq 5,Ioniq 6,Bayon
Infiniti:Q50,Q60,FX,QX70
Isuzu:D-Max,Trooper
Jaguar:XE,XF,XJ,F-Type,F-Pace,E-Pace,I-Pace
Jeep:Wrangler,Renegade,Compass,Cherokee,Grand Cherokee,Avenger
Kia:Picanto,Rio,Ceed,XCeed,Sportage,Sorento,Niro,Stonic,Optima,EV3,EV6,EV9,Soul
Lada:Niva,Vesta,Samara
Lancia:Delta,Ypsilon,Lybra
Land Rover:Defender,Discovery,Discovery Sport,Freelander,Range Rover,Range Rover Sport,Range Rover Evoque,Range Rover Velar
Leapmotor:T03,C10
Lexus:IS,ES,LS,CT,NX,RX,UX,GX,LX
Mazda:2,3,5,6,CX-3,CX-30,CX-5,CX-60,CX-7,CX-9,MX-5,MX-30
Mercedes-Benz:A-Class,B-Class,C-Class,E-Class,S-Class,G-Class,M-Class,V-Class,CLA,CLC,CLK,CLS,GL,GLA,GLB,GLC,GLE,GLK,GLS,SL,SLK,EQA,EQB,EQC,EQE,EQS,Vito,Sprinter
MG:MG4,ZS,HS,MG5
MINI:Cooper,Countryman,Clubman,One
Mitsubishi:Lancer,Colt,ASX,Eclipse Cross,Outlander,Pajero,L200
NIO:ET5,ET7,ES6
Nissan:Micra,Note,Almera,Primera,Juke,Qashqai,X-Trail,Leaf,Ariya,Navara,Patrol,Pathfinder
Opel:Corsa,Astra,Insignia,Vectra,Zafira,Meriva,Mokka,Grandland,Crossland,Adam,Antara,Combo,Vivaro
Peugeot:106,107,108,206,207,208,301,306,307,308,406,407,508,607,2008,3008,4007,5008,Partner,Rifter,Boxer
Polestar:1,2,3,4
Porsche:911,718,Boxster,Cayman,Macan,Cayenne,Panamera,Taycan
Renault:Clio,Megane,Scenic,Captur,Kadjar,Koleos,Austral,Arkana,Laguna,Espace,Twingo,Zoe,Kangoo,Trafic,Master
SEAT:Ibiza,Leon,Cordoba,Toledo,Altea,Ateca,Arona,Alhambra
Škoda:Fabia,Octavia,Superb,Rapid,Scala,Karoq,Kodiaq,Kamiq,Yeti,Enyaq,Citigo
Smart:Fortwo,Forfour,#1,#3
Subaru:Impreza,Legacy,Outback,Forester,XV,WRX
Suzuki:Swift,Vitara,Grand Vitara,SX4,S-Cross,Jimny,Ignis,Alto
Tesla:Model S,Model 3,Model X,Model Y,Cybertruck,Roadster
Toyota:Yaris,Yaris Cross,Corolla,Auris,Avensis,Camry,Prius,Aygo,C-HR,RAV4,Land Cruiser,Hilux,Verso,Highlander,bZ4X,Supra
Volkswagen:Golf,Passat,Polo,Tiguan,Touareg,Touran,Sharan,Arteon,Jetta,Bora,CC,Scirocco,Beetle,Up,T-Roc,T-Cross,Taigo,Caddy,Transporter,Multivan,Amarok,ID.3,ID.4,ID.5,ID.7,ID. Buzz
Volvo:S40,S60,S80,S90,V40,V50,V60,V70,V90,XC40,XC60,XC70,XC90,EX30,EX90
XPeng:G6,G9,P7
Zeekr:001,X,7X`;
const extra = "Aixam|Aurus|Avatr|BAIC|Borgward|Brilliance|Bugatti|Buick|Changan|Chery|Datsun|Denza|DFSK|Dongfeng|Eagle|Ferrari|Fisker|Forthing|GAZ|Genesis|GMC|GWM|Haval|Hongqi|Hummer|Ineos|Iveco|JAC|Jaecoo|KGM|Koenigsegg|Lamborghini|Landwind|Li Auto|Lifan|Lincoln|Lotus|Lucid|Lynk & Co|Mahindra|Maserati|Maxus|Maybach|McLaren|Mercury|Moskvich|Omoda|Ora|Pagani|Plymouth|Pontiac|Proton|RAM|Rivian|Rolls-Royce|Rover|Saab|Saturn|Scion|Seres|SsangYong|Tata|Togg|Trabant|UAZ|VAZ|VinFast|Voyah|Wartburg|Wey|Xiaomi|ZAZ|Москвич|ГАЗ|УАЗ";
export function key(s:string) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[\s.-]/g,"");
}
export function brand(s:string) {
  const k=key(s);
  return k==="vw" ? "volkswagen" : k==="mercedes" ? "mercedesbenz" : k;
}
export function fits(car:Vehicle, choice:Vehicle) {
  return (!choice.make || brand(car.make)===brand(choice.make)) &&
    (!choice.model || key(car.model)===key(choice.model));
}
export function catalog(cars:Vehicle[]) {
  const index=new Map<string,{name:string; count:number; models:Map<string,{name:string;count:number}>}>();
  function add(make:string, model="", count=0) {
    const id=brand(make);
    if(!id) return;
    if(!index.has(id)) index.set(id,{name:make.trim(),count:0,models:new Map()});
    const row=index.get(id)!;
    row.count+=count;
    if(!key(model)) return;
    if(!row.models.has(key(model))) row.models.set(key(model),{name:model.trim(),count:0});
    row.models.get(key(model))!.count+=count;
  }
  for(const line of seed.split("\n")){
    const [make,models]=line.split(":");
    for(const model of models.split(",")) add(make,model);
  }
  for(const make of extra.split("|")) add(make);
  for(const car of cars) add(car.make,car.model,1);
  const sort=(a:{name:string},b:{name:string})=>a.name.localeCompare(b.name,"en",{numeric:true,sensitivity:"base"});
  return [...index.values()].sort(sort).map(row=>({...row,models:[...row.models.values()].sort(sort)}));
}

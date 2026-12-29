#!/usr/bin/env python3 -I
"""Load the surveyors' price sheet (HUBB-Price-Sheet-David-SIMPLE.pdf, Dec 2026) into the price list.
Sheet prices are inc VAT; the database holds ex VAT (price / 1.2). Lowest prices go to the admin-only table.
Re-runnable: matches by code. --dry prints without writing."""
import json, os, sys, urllib.request
def env():
    for line in open(os.path.join(os.path.dirname(__file__), '..', '.env.local')):
        line=line.strip()
        if line and not line.startswith('#') and '=' in line: k,v=line.split('=',1); os.environ.setdefault(k, v.strip().strip('"'))
env()
URL, KEY = os.environ['VITE_SUPABASE_URL'], os.environ['SUPABASE_SERVICE_ROLE_KEY']
def call(path, method='GET', body=None, prefer=None):
    h={'apikey':KEY,'Authorization':f'Bearer {KEY}','Content-Type':'application/json','User-Agent':'curl/8'}
    if prefer: h['Prefer']=prefer
    req=urllib.request.Request(URL+'/rest/v1/'+path, data=json.dumps(body).encode() if body is not None else None, method=method, headers=h)
    with urllib.request.urlopen(req) as r: d=r.read(); return json.loads(d) if d else None
ex = lambda inc: None if inc is None else round(inc/1.2, 2)

CATS = [('mould','1. Mould',10),('ventilation','2. Ventilation and condensation',20),('damp_plastering','3. Rising damp and plastering',30),('redecorating','4. Redecorating',40),
        ('wall_sprays','5. Wall sprays and clear coats',50),('roof','6. Roof',60),('loft','7. Loft insulation and boarding',70),('spray_foam','8. Spray foam removal (skip included)',80),
        ('timber','9. Timber and woodworm',90),('leaks_drains','10. Leaks, drains and ground works (HUBB Group Maintenance Ltd)',100),('surveys','11. Surveys and reports (fixed, no discount)',110),('add_ons','12. Add to the order',120)]
# (code, category, name, note, unit, price_inc, covers, extra_inc, lowest_inc, lowest_extra_inc, no_discount)
F='fixed'; R='room'; E='each'
ITEMS = [
 ('M1','mould','Mould treatment','First room, then each extra room on the same visit','room',1314,1,654,960,480,0),
 ('M2','mould','Mould treatment, bathroom or box room only',None,F,954,None,None,714,None,0),
 ('M3','mould','Whole house mould treatment, up to 6 rooms',None,F,4740,None,None,3540,None,0),
 ('M4','mould','Whole house fogging (after the clean)',None,F,1554,None,None,1140,None,0),
 ('M5','mould','Air scrubber during works',None,'day',234,None,None,174,None,0),
 ('M6','mould','Stain block and anti-mould paint, walls and ceiling',None,'room',1434,None,None,1074,None,0),
 ('M7','mould','Anti-condensation thermal paint, walls and ceiling',None,'room',1674,None,None,1260,None,0),
 ('M8','mould','Renew mouldy sealant, bath or shower',None,E,294,None,None,222,None,0),
 ('M9','mould','Remove mouldy carpet and underlay',None,'room',354,None,None,264,None,0),
 ('M10','mould','Mould clean to wardrobe or large furniture',None,E,234,None,None,174,None,0),
 ('V1','ventilation','PIV loft unit, supplied and fitted',None,E,2394,None,None,1800,None,0),
 ('V2','ventilation','PIV loft unit with heater',None,E,2754,None,None,2070,None,0),
 ('V3','ventilation','Wall-mounted PIV unit for flats',None,E,2874,None,None,2154,None,0),
 ('V4','ventilation','Replace extractor fan with humidity-sensing fan',None,E,714,None,None,534,None,0),
 ('V5','ventilation','New extractor fan, core drilled through outside wall',None,E,1194,None,None,894,None,0),
 ('V6','ventilation','New ceiling fan, ducted through loft',None,E,1554,None,None,1170,None,0),
 ('V7','ventilation','Kitchen extractor ducted to outside',None,E,1314,None,None,990,None,0),
 ('V8','ventilation','Single-room heat recovery fan',None,E,2034,None,None,1530,None,0),
 ('V9','ventilation','Core vent or air brick through outside wall',None,E,474,None,None,354,None,0),
 ('V10','ventilation','Trickle vent fitted to window frame',None,E,234,None,None,174,None,0),
 ('V11','ventilation','Tumble dryer vent through outside wall',None,E,474,None,None,354,None,0),
 ('V12','ventilation','Trim door bottom for air flow',None,E,114,None,None,84,None,0),
 ('V13','ventilation','PIV or fan service and new filters',None,E,234,None,None,174,None,0),
 ('V14','ventilation','Dehumidifier hire, delivered and collected',None,'week',174,None,None,132,None,0),
 ('D1','damp_plastering','Rising damp treatment complete: DPC injection, hack off, waterproof render and skim to 1.2 m',None,'m',3444,8,418.80,2676,325.20,0),
 ('D2','damp_plastering','DPC injection only',None,'m',828,6,138,612,102,0),
 ('D3','damp_plastering','Hack off, waterproof render and skim only',None,'m2',2340,10,234,1860,186,0),
 ('D4','damp_plastering','Hack off and replaster, standard plaster (wall not damp)',None,'m2',870,5,174,660,132,0),
 ('D5','damp_plastering','Skim coat only over sound wall',None,'m2',720,8,90,528,66,0),
 ('D6','damp_plastering','Plasterboard and skim to wall',None,'m2',810,5,162,600,120,0),
 ('D7','damp_plastering','Damp proof membrane to wall, board and skim',None,'m2',1350,5,270,1020,204,0),
 ('D8','damp_plastering','Insulated plasterboard to cold wall, with skim',None,'m2',1470,5,294,1110,222,0),
 ('D9','damp_plastering','Tanking slurry to wall, above ground',None,'m2',1470,5,294,1110,222,0),
 ('D10','damp_plastering','Overboard and skim ceiling',None,'m2',750,5,150,570,114,0),
 ('D11','damp_plastering','Patch repair to plaster, up to 1 m²',None,E,354,None,None,264,None,0),
 ('D12','damp_plastering','Liquid damp proof membrane to concrete floor',None,'m2',1140,10,114,840,84,0),
 ('D13','damp_plastering','Take off and refit skirting','Add-on, no minimum','m',54,None,None,42,None,0),
 ('D14','damp_plastering','New skirting, supplied and fitted','Add-on, no minimum','m',90,None,None,66,None,0),
 ('D15','damp_plastering','Take off and refit radiator',None,E,318,None,None,234,None,0),
 ('D16','damp_plastering','Take off and refit socket or switch',None,E,150,None,None,114,None,0),
 ('D17','damp_plastering','Take out and refit kitchen base unit',None,E,234,None,None,174,None,0),
 ('D18','damp_plastering','Extra air brick for under-floor ventilation',None,E,414,None,None,312,None,0),
 ('R1','redecorating','Mist coat and two coats of emulsion on new plaster',None,'m2',384,10,38.40,288,28.80,0),
 ('R2','redecorating','Redecorate room, walls only',None,'room',1074,None,None,810,None,0),
 ('R3','redecorating','Redecorate room, walls and ceiling',None,'room',1434,None,None,1074,None,0),
 ('R4','redecorating','Redecorate room complete, with woodwork',None,'room',1914,None,None,1434,None,0),
 ('R5','redecorating','Ceiling only, stain block and paint',None,'room',534,None,None,402,None,0),
 ('R6','redecorating','Hall, stairs and landing, walls and ceiling',None,F,2940,None,None,2220,None,0),
 ('R7','redecorating','Paint new skirting, undercoat and top coat','Add-on, no minimum','m',21.60,None,None,16.80,None,0),
 ('R8','redecorating','Strip wallpaper',None,'room',474,None,None,354,None,0),
 ('R9','redecorating','Hang lining paper',None,'room',834,None,None,630,None,0),
 ('R10','redecorating','Make good and paint around a new fan or vent',None,E,174,None,None,132,None,0),
 ('W1','wall_sprays','Clear coat water-repellent spray to outside walls','Measure the full wall, windows included','m2',4380,45,96,3300,72,0),
 ('W2','wall_sprays','Clear coat guide: mid terrace, front and back',None,F,4740,None,None,3540,None,0),
 ('W3','wall_sprays','Clear coat guide: bungalow',None,F,5340,None,None,4020,None,0),
 ('W4','wall_sprays','Clear coat guide: end terrace or semi, three sides',None,F,7140,None,None,5340,None,0),
 ('W5','wall_sprays','Clear coat guide: detached, four sides',None,F,9540,None,None,7140,None,0),
 ('W6','wall_sprays','Coloured weatherproof wall coating',None,'m2',7140,47,150,5340,114,0),
 ('W7','wall_sprays','Render soft wash and biocide treatment','Add-on, no minimum','m2',45.60,None,None,33.60,None,0),
 ('W8','wall_sprays','Brick clean before spraying','Add-on, no minimum','m2',54,None,None,40.80,None,0),
 ('W9','wall_sprays','Rake out and repoint brickwork','Add-on, no minimum','m2',222,None,None,168,None,0),
 ('W10','wall_sprays','Render crack repair before spraying','Add-on, no minimum','m',78,None,None,57.60,None,0),
 ('W11','wall_sprays','Reseal around window or door frame',None,E,114,None,None,84,None,0),
 ('RF1','roof','Roof moss removal and biocide treatment',None,'m2',2340,46,50.40,1740,38.40,0),
 ('RF2','roof','Moss removal guide: semi',None,F,2940,None,None,2220,None,0),
 ('RF3','roof','Moss removal guide: detached',None,F,4140,None,None,3114,None,0),
 ('RF4','roof','Roof clear sealant spray after cleaning','Add-on, no minimum','m2',57.60,None,None,43.20,None,0),
 ('RF5','roof','Roof coloured coating spray',None,'m2',7140,62,114,5340,84,0),
 ('RF6','roof','Rebed and repoint ridge tiles','Add-on, no minimum','m',174,None,None,132,None,0),
 ('RF7','roof','Replace broken or slipped tile',None,E,78,None,None,57.60,None,0),
 ('RF8','roof','Chimney clean, repair and weatherproof coating',None,E,1260,None,None,946.80,None,0),
 ('RF9','roof','Chimney repoint',None,E,1554,None,None,1170,None,0),
 ('RF10','roof','Chimney cowl or cap, supplied and fitted',None,E,474,None,None,354,None,0),
 ('RF11','roof','Gutter clear, whole house',None,F,474,None,None,354,None,0),
 ('RF12','roof','Replace gutter','Add-on, no minimum','m',150,None,None,114,None,0),
 ('RF13','roof','Replace downpipe',None,E,414,None,None,312,None,0),
 ('L1','loft','Rip out: remove and dispose of old or wet insulation',None,'m2',1152,30,38.40,864,28.80,0),
 ('L2','loft','Top up existing insulation to 270 mm',None,'m2',1512,30,50.40,1152,38.40,0),
 ('L3','loft','New 270 mm insulation to bare loft floor',None,'m2',2088,30,69.60,1584,52.80,0),
 ('L4','loft','Rigid insulation between rafters',None,'m2',1740,10,174,1320,132,0),
 ('L5','loft','Clear loft of contents, bagged and taken away',None,F,714,None,None,534,None,0),
 ('L6','loft','Raised loft boarding on legs over insulation',None,'m2',1500,10,150,1140,114,0),
 ('L7','loft','Loft boarding fixed straight to joists',None,'m2',1020,10,102,780,78,0),
 ('L8','loft','Aluminium loft ladder, supplied and fitted',None,E,954,None,None,714,None,0),
 ('L9','loft','Timber loft ladder with insulated hatch',None,E,1554,None,None,1170,None,0),
 ('L10','loft','New or enlarged loft hatch',None,E,834,None,None,630,None,0),
 ('L11','loft','Insulate and draught seal existing hatch',None,E,354,None,None,264,None,0),
 ('L12','loft','Loft light and switch',None,E,414,None,None,312,None,0),
 ('L13','loft','Roof tile vent, supplied and fitted',None,E,474,None,None,354,None,0),
 ('L14','loft','Felt lap vents, pack of 10 fitted',None,E,414,None,None,312,None,0),
 ('L15','loft','Eaves vent trays','Add-on, no minimum','m',57.60,None,None,43.20,None,0),
 ('L16','loft','Lag water tank and loft pipes',None,F,474,None,None,354,None,0),
 ('SF1','spray_foam','Remove soft (open cell) foam',None,'m2',5940,39,150,4500,114,0),
 ('SF2','spray_foam','Remove hard (closed cell) foam',None,'m2',5940,30,198,4500,150,0),
 ('SF3','spray_foam','Roof timber check and photo report for lender',None,F,594,None,None,450,None,0),
 ('SF4','spray_foam','Timber preservative spray to rafters after removal','Add-on, no minimum','m2',33.60,None,None,25.20,None,0),
 ('SF5','spray_foam','Repair torn roof felt or membrane','Add-on, no minimum','m2',90,None,None,66,None,0),
 ('SF6','spray_foam','Insulate loft floor after removal, 270 mm','Add-on, no minimum','m2',69.60,None,None,52.80,None,0),
 ('T1','timber','Woodworm spray treatment','First room or floor, then each extra room on the same visit','room',1740,1,954,1314,714,0),
 ('T2','timber','Woodworm spray treatment, loft timbers',None,F,2220,None,None,1674,None,0),
 ('T3','timber','Woodworm treatment, whole house up to 3 bed',None,F,4740,None,None,3540,None,0),
 ('T4','timber','Lift and relay floorboards for access',None,'room',594,None,None,450,None,0),
 ('T5','timber','Replace rotten floorboards and treat','Add-on, no minimum','m2',318,None,None,234,None,0),
 ('T6','timber','Cut out and splice rotten joist end',None,E,954,None,None,714,None,0),
 ('T7','timber','New floor joist, up to 4 metres',None,E,1194,None,None,894,None,0),
 ('T8','timber','Wet rot repair to frame, sill or skirting',None,E,594,None,None,450,None,0),
 ('T9','timber','Dry rot of any size','Do not price on the day. Call the office',F,None,None,None,None,None,0),
 ('LD1','leaks_drains','Leak detection engineer on site',None,'hr',156,None,None,None,None,1),
 ('LD2','leaks_drains','Leak detection, out of hours',None,'hr',180,None,None,None,None,1),
 ('LD3','leaks_drains','Tracer gas test, only if needed (about)',None,F,300,None,None,None,None,1),
 ('LD4','leaks_drains','Dehumidifier hire for drying',None,'week',174,None,None,132,None,0),
 ('LD5','leaks_drains','Air mover hire for drying',None,'week',114,None,None,84,None,0),
 ('LD6','leaks_drains','Moisture check visit and drying certificate',None,E,234,None,None,174,None,0),
 ('LD7','leaks_drains','CCTV drainage survey with written report',None,F,598.80,None,None,None,None,1),
 ('LD8','leaks_drains','Drain call out','First hour, then per half hour','hr',192,1,117.60,None,None,1),
 ('LD9','leaks_drains','Drain call out, out of hours','First hour, then per half hour','hr',252,1,156,None,None,1),
 ('LD10','leaks_drains','Aco channel drain, supplied and fitted',None,'m',1242,3,414,936,312,0),
 ('LD11','leaks_drains','Gravel French drain along wall','Add-on, no minimum','m',354,None,None,264,None,0),
 ('LD12','leaks_drains','Lower ground level to below the DPC','Add-on, no minimum','m',294,None,None,222,None,0),
 ('LD13','leaks_drains','Replace gully',None,E,834,None,None,630,None,0),
 ('LD14','leaks_drains','Drain patch liner',None,E,954,None,None,714,None,0),
 ('LD15','leaks_drains','Drain dig up and repair, soakaways','Do not price on the day. Call the office',F,None,None,None,None,None,0),
 ('S1','surveys','Damp and mould survey with written report',None,F,478.80,None,None,None,None,1),
 ('S2','surveys','Timber and woodworm survey with written report',None,F,478.80,None,None,None,None,1),
 ('S3','surveys','Spray foam roof inspection with report for lender',None,F,478.80,None,None,None,None,1),
 ('S4','surveys','Thermal imaging heat loss survey with report',None,F,478.80,None,None,None,None,1),
 ('S5','surveys','Survey fee credit when works are ordered','Half the survey fee comes off the order',F,-239.40,None,None,None,None,1),
 ('A1','add_ons','Waste removal, per order (from)','More for large jobs, ask the office',F,318,None,None,None,None,1),
 ('A2','add_ons','Insurance backed guarantee, per order',None,F,546,None,None,None,None,1),
 ('A3','add_ons','Move and protect furniture',None,'room',174,None,None,132,None,0),
 ('A4','add_ons','Access tower above two storeys or awkward access',None,E,474,None,None,354,None,0),
 ('A5','add_ons','Scaffold','Do not price on the day. Call the office',F,None,None,None,None,None,0),
 ('A6','add_ons','Parking and congestion charges','At cost',E,None,None,None,None,None,1),
]
UNIT = {'room':'room','day':'day','week':'week','hr':'hr','m':'m','m2':'m2','fixed':'fixed','each':'each'}
dry = '--dry' in sys.argv
print(f"{len(ITEMS)} items in {len(CATS)} categories{' (dry run)' if dry else ''}")
if not dry:
    call('price_categories?on_conflict=slug','POST',[{'slug':s,'name':n,'sort':o,'active':True} for s,n,o in CATS],'resolution=merge-duplicates,return=minimal')
    existing = {r['code']: r['id'] for r in call('pricing_templates?select=id,code&code=not.is.null')}
    old = call('pricing_templates?select=id,code&code=is.null')
    if old: call('pricing_templates?code=is.null','PATCH',{'active':False},'return=minimal'); print(f"  {len(old)} old uncoded items deactivated")
    for i,(code,cat,name,note,unit,price,covers,extra,low,lowx,nodisc) in enumerate(ITEMS):
        u = UNIT[unit]
        spec = (note or '')
        row = {'code':code,'category':cat,'description':name,'specification':spec.strip() or None,'unit':u,'unit_price':ex(price),'covers_qty':covers,'extra_price':ex(extra),
               'sheet_note':note,'notes':'No discount' if nodisc else None,'vat_rate':20,'active':True,'sort':i*10,'min_charge':None}
        if code in existing: res = call(f"pricing_templates?id=eq.{existing[code]}",'PATCH',row,'return=representation')
        else: res = call('pricing_templates','POST',row,'return=representation')
        iid = res[0]['id']
        if low is not None or lowx is not None:
            call('price_item_costs?on_conflict=item_id','POST',[{'item_id':iid,'floor_price':ex(low),'floor_extra':ex(lowx)}],'resolution=merge-duplicates,return=minimal')
    print("  loaded")
    n = call('pricing_templates?select=id&active=eq.true'); print(f"  active items now: {len(n)}")
else:
    for code,cat,name,note,unit,price,covers,extra,low,lowx,nodisc in ITEMS[:6]: print(' ',code,name,'| ex VAT',ex(price),'covers',covers,'extra ex',ex(extra),'floor ex',ex(low))

# Builds the 1.12.2 recovery-code word list candidate (docs/recovery-wordlist-candidate.*).
#   python3 -I scripts/wordlist/build_words.py <dir with the sources> ; writes <dir>/../words_out.json
# Sources (download into <dir>):
#   bip39.txt      https://raw.githubusercontent.com/bitcoin/bips/master/bip-0039/english.txt
#                  (sha256 2f5eed53a4727b4bf8880d8f3f199efc90e58503646d9ff8eff3a2ed3b24dbda)
#   eff_short1.txt https://www.eff.org/files/2016/09/08/eff_short_wordlist_1.txt (CC BY 3.0 US)
import sys,re,json
D=sys.argv[1]
bip=[w.strip() for w in open(f"{D}/bip39.txt")]
effs=[l.split()[1] for l in open(f"{D}/eff_short1.txt")]
cur="ace amber apple arena away badge ball basil berry bloom brave cedar chant clover comet crowd derby eagle final flint grass green hazel honey ivy league lemon lilac lime match mint noble olive oracle pace pearl pitch plum press rally robin score spark stand swift table topaz tulip winner".split()
B,E,C=set(bip),set(effs),set(cur)
pool=sorted(w for w in B|E|C if re.fullmatch(r"[a-z]{3,7}",w))

# 1. Tone: offensive, violent, grim, crude, body, religion/politics, insults, gambling/drugs.
TONE="""abuse addict alcohol arrest assault attack bomb bullet coffin corpse crime cruel danger dead deadly death debt demon
devil die died dies dying divorce drug drugs drunk evil fatal gun guns hate hated hell horror hostile hurt jail kill killer
knife lethal murder naked panic pistol poison prison rage rape rifle riot rob robber scam shoot sick slave slay stab steal
suicide terror theft toilet torture toxic ugly victim violent virus war weapon wreck bleed blood bloody bruise grave grief
cancer cough fever injury pain painful wound tumor ill illness disease vomit puke fart poop pee snot burp booger butt
sexy sex breast nipple bra bikini nude kiss lust erotic flirt pervert god pray prayer church bible jesus satan islam nazi
racist cult sin sinner holy angel fat fatty obese dumb stupid idiot moron loser lazy fool foolish crazy insane mad freak
weird gross nasty filthy dirty rotten stink stinky smelly sloppy greedy jealous envy lie liar cheat bet casino gamble
beer wine vodka whisky cigar smoke tobacco opium crack weed pill pills hostage bandit pirate thief fraud fake guilty
sue lawsuit tragic awful bitter cry crying sad sorry upset angry anger enemy fight punch kick slap spank whip chain
cage trap hunt hunter bait fur prey grenade army soldier missile tank? shotgun ammo bandage hospital clinic surgery funeral
widow orphan hungry poor poverty broke bankrupt lonely ghost zombie vampire skull bones blade sword axe arrow spear
hazard tackle? flesh gut guts organ bowel liver kidney sweat drool spit itch rash lice flea flu germ""".replace("?","").split()
# 2. Sound-alikes: drop every member of a common homophone set.
HOMO="""right write rite sea see night knight pair pear pare flour flower bear bare dear deer hair hare heal heel hole whole
hour our made maid mail male meat meet peace piece plain plane rain reign rein road rode sail sale son sun tail tale toe tow
wait weight weak week wear where wood would blue blew knew new know so sew sow through threw ate eight buy by bye cell sell
cent scent sent flu flew for four groan grown hear here higher hire horse hoarse idle idol inn key quay loan lone mind mined
none nun oar ore one won pail pale past passed pause paws peak peek berry bury steel steal stair stare tide tied waist waste
way weigh wine whine which witch whether weather board bored brake break coarse course dew due dye fair fare feat feet
find fined fir flee fort fought foul fowl grate great guest guessed heard herd him hymn knot not lead led lessen lesson maize
maze medal meddle metal mettle might mite muscle mussel naval navel owe pain pane pedal peddle poll pole pray prey real reel
ring wring role roll root route rose rows scene seen seam seem sole soul some sum stake steak story storey suite sweet tea tee
their there throne thrown toad towed vain vein war wore warn worn wave waive whale wail wheel yoke yolk you ewe beach beech
bean been beat beet bee berth birth bold bowled boy buoy bread bred bridal bridle chord cord cite sight site close clothes
creek creak crews cruise days daze desert dessert dough doe flair flare forth fourth gait gate gene jean hall haul hay hey
high hoes hose hold holed knead need knows nose lain lane links lynx loot lute mall maul manner manor mare mayor missed mist
moose mousse moan mown nay neigh ode owed peal peel pier peer pour pore rap wrap raise rays read reed red rest wrest ruff rough
rye wry sack seas sees seize shoe shoo side sighed sign sine sleigh soar sore stalk stork straight strait tacks tax team teem
tern turn thyme time tick tier tear told tolled troop troupe urn earn vary very we wee whirled world yew plum plumb ball bawl
bowl boll hour sundae sunday aloud allowed ant aunt baron barren bolder boulder bough bow cash cache ceiling sealing cereal
serial colonel kernel council counsel dual duel fairy ferry fawn faun flea flex hew hue knit nit lie lye lien loon mantel mantle
mince mints minor miner mussel oral aural pause pea pee pole profit prophet rack wrack rung wrung slight sleight soared sword
sum tease teas tic toll tole verses versus vial vile wade weighed wax whacks yore your""".split()
# 3. UK/US spellings and -ise/-ize: drop both forms.
UKUS="""color colour gray grey favor favour honor honour humor humour labor labour neighbor center centre theater theatre meter
metre liter litre fiber fibre jewelry mold mould plow plough tire tyre curb kerb check cheque program draft draught mom mum
pajama cozy cosy donut doughnut ax axe defense license practice analyze rumor rumour savior valor vapor odor flavor flavour
armor armour harbor harbour tumor mustache moustache gauge chili chilli whiskey whisky""".split()
# 4. Read-through (11 Dec): grim, crude, insulting, brands, politics/religion,
#    nationalities, gambling, fragments, plurals of listed words, leftover
#    sound-alikes, hard spellings.
REVIEW="""aids aide agony asthma polio coma fetal rabid demise misery decay gore filth guilt curse swear damage debris deaf
accuse alibi inmate dowry grope hump panty thong thigh bust sham slum vice wager poker gag nag snort spew arson betray
bribe drown siege slain mace cannon canon raid evict exile chump wimp slob bully prude rude dingy mousy petty scorn sneer
taunt ditzy ritzy trump pagan gospel saint sect bless dutch latin roman ebay xerox yahoo coke jeep kung mardi mumbo petri
folic bok boney acts gains limes lyrics twins stays wages skies two eye border aisle chute genre tarot acre lasso rigor
savor vixen yoyo debris decor creme sepia foyer naive niece
suffer tongue tissue stairs symbol salmon unique
crash regret reject cramp vacuum""".split()
def hard(w):
    if re.match(r"(kn|wr|gn|ps|rh|pn)",w): return "silent start"
    if re.search(r"(mb|gm|mn|bt)$",w): return "silent end"
    if re.search(r"ough|augh|eigh|ei|ae|oe$|ph",w): return "spelling"
    if re.search(r"(.)\1\1",w): return "triple"
    if re.search(r"q(?!u)|x[aeiou]?x|zz",w): return "odd letters"
    return None
removed={}
keep=[]
for w in pool:
    why = ("read-through" if w in REVIEW else "tone" if w in TONE else "sound-alike" if w in HOMO else "uk/us" if w in UKUS else hard(w))
    if why: removed.setdefault(why,[]).append(w)
    else: keep.append(w)
# Rank: in BOTH common lists first, then BIP39, then EFF short; shorter first; then a-z.
rank=lambda w:(-(w in B)-(w in E)-(w in C), len(w), w)
keep.sort(key=rank)
final=sorted(keep[:2048]); spare=sorted(keep[2048:])
print("pool",len(pool),"kept",len(keep),"final",len(final),"spare",len(spare))
for k,v in removed.items(): print(f"removed {k}: {len(v)}")
lens=[len(w) for w in final]; print("lengths", {n:lens.count(n) for n in sorted(set(lens))}, "avg %.2f"%(sum(lens)/len(lens)))
print("from: both",sum(w in B and w in E for w in final),"bip only",sum(w in B and w not in E for w in final),"eff only",sum(w in E and w not in B for w in final))
print("old 50 kept:",sum(w in C for w in final),"dropped:",[w for w in cur if w not in final])
json.dump({"final":final,"spare":spare,"removed":removed},open(f"{D}/../words_out.json","w"),indent=0)

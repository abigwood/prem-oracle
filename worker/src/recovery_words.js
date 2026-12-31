// The 1.12.2 recovery-code word list: 2,048 words, so each word is exactly
// 11 random bits and a code (three words) is one of 2^33 (about 8.6 billion).
//
// Generated from docs/recovery-wordlist-candidate.txt (one word per line, the
// approved list; scripts/wordlist/build_words.py builds that file). A test
// (recovery_words.test.mjs) pins this module to that file word for word.
//
// Third-party notices: the list is a filtered selection from the BIP39 English
// word list (MIT License) and EFF's Short Wordlist (CC BY 3.0 US), plus Prem
// Oracle's own original 49 words. The full notices, which ship with this list,
// are in scripts/wordlist/NOTICE.md.
//
// Every word is lower-case a-z only (3-6 letters), so normRecovery() leaves it
// unchanged. Never reorder or edit this list once codes have been issued from
// it: a code is stored as its words, but the derivation in
// /admin/recovery-reset (v2) indexes into this exact order.
export const RECOVERY_WORDS = Object.freeze((
  "able about above absent absorb absurd access ace acid acorn across act action actor actual adapt " +
  "add adjust admit adult advice afar affair affix afford afraid again age aged agent agile aging " +
  "agree ahead aim air ajar alarm album alert alias alien alike alive all alley allow almost aloft " +
  "aloha alone also alter always amber amend amino among amount ample amuse amused anchor angle " +
  "animal ankle annual answer any apart appear apple april apron aqua arch arctic area arena argue " +
  "arise arm armed aroma around array arrive art artist ashen ashes ask aspect asset assist assume " +
  "atlas atom attend attic audio audit august author auto avert avoid awake award aware away awoke " +
  "axis baby bacon badge bag bagel baggy baked baker balmy bamboo banana banjo banner bar barely " +
  "barge barn barrel base bash basic basil bask basket batch bath baton bats battle beauty become " +
  "beef before begin behave behind below belt bench best better beyond bid bike bind bird black " +
  "blame blank blast blaze bleak blend blimp blind blink bloat blob blog bloom blot blouse blunt " +
  "blur blurt blush boast boat body boil bolt bone boned bonus bony book boost booth boots boring " +
  "borrow boss botch both bottom bounce box boxer brain brand brass brave breed breeze brick bride " +
  "bridge brief bright brim bring brink brisk broad broil broken bronze brook broom brown brush " +
  "bubble buck bud buddy budget buggy build bulb bulge bulk bunch bundle bunker bunny bunt burden " +
  "burger burst bus bush busy butter buyer cabin cable cactus cadet cake call calm cameo camera " +
  "camp can canal cancel candy cane canvas canyon cape car carbon card cargo carol carpet carry " +
  "cart carve case castle casual cat catch cattle cause cave cedar celery cement census chair chalk " +
  "change chant chaos charge charm chase chat cheap cheek cheer cheese chef cherry chess chest chew " +
  "chief child chill chip choice chomp choose chop chow chuck chunk churn cider cinch circle city " +
  "civic civil clad claim clamp clap clash clasp class claw clay clean clear cleat cleft clerk " +
  "clever click client cliff cling clink clip cloak clock clog clone cloth cloud clover clown club " +
  "clump clutch coach coast coat cod code coffee coil coin cola cold colt come comet comic comma " +
  "common cone cook cool cope copper copy coral core cork corn cost cot cotton couch couple cousin " +
  "cover coyote cradle craft cram crane crank crate crater crave crawl cream credit crepe crept " +
  "crew crib cried crisp critic crook crop cross crouch crowd crown crunch crush crust cub cube cup " +
  "cupid cure curl curry curve curvy cushy custom cut cute cycle dab dad daily dairy daisy damp " +
  "dance dandy daring darn dart dash data date dawn day deal dean debate debit debug decade decaf " +
  "decal decide deck decoy deed define defy degree delay demand denial denim dense dent deny depart " +
  "depend depth deputy derby derive design desk detail detect device devote dial diary dice diesel " +
  "diet differ dig dill dime dimly diner dinner direct dirt disco dish disk ditch divert divide " +
  "dock doctor dodge dog doing doll domain dome donate donkey donor door dose dot double dove down " +
  "doze drab dragon drama drank draw dream dress dried drift drill drink drip drive drone droop " +
  "drop drove drum dry duck duct dude dug duke dune duo during dusk dust duty dwarf dwell eager " +
  "eagle early earth easel easily east easy eaten eats ebony ebook echo edge edit eel effort egg " +
  "eject elbow elder elf elite elk elm elope else elude elves email embark embody emerge emit " +
  "employ empty emu enable enact end energy engage engine enjoy enlist enrich enroll ensure enter " +
  "entire entry envoy equal equip era erase erode error erupt escape essay estate etch ethics evade " +
  "even evoke evolve exact excess excite excuse exist exit exotic expand expect expire expose " +
  "extend extra fable fabric face faced fact fade faint faith fall false fame family famous fan " +
  "fancy fang farm father fault fax feast fee feed feel female femur fence fend fetch few field " +
  "fifth fifty figure file film filter final finch fine finger finish fire firm first fiscal fish " +
  "fit five fix flag flaky flame flap flash flask flat fled flick flight fling flint flip float " +
  "flock floor flop floss fluid flush fly flyer foam focus fog foil fold folk follow food foot " +
  "force forest forget fork forum fossil foster found fox frail frame fray fresh fried friend frill " +
  "fringe frisk frog from front frost froth frown froze frozen fruit fuel fun funny fury future " +
  "gadget gain gala galaxy game gap garage garden garlic gas gasp gather gave gaze gear gecko geek " +
  "gem genius gentle giant gift gig giggle gills ginger girl give given giver glad glance glare " +
  "glass glide globe gloom glory gloss glove glow glue goal goat going gold golf gong good gooey " +
  "goofy goose gossip govern gown grab grace grain grant grape grasp grass gravy green greet grew " +
  "grid grill grip grit groom group grow growl grub grunt guard guess guide guitar gulf gulp gummy " +
  "guru gush guy gym habit half halo halt hammer hand happy hard harm harsh hash hasty hat hatch " +
  "have haven hawk hazel hazy head health heap heart heat heave heavy hedge hefty hello helmet help " +
  "hen herbs hero hers hidden hill hint hip hobby hockey hollow home honey hood hope horn host " +
  "hotel hover hub hug huge hula hull human humble humid hung hunk hurdle hurry hush hut hybrid ice " +
  "icing icon icy idea igloo ignore image immune impact impose inch income index indoor infant " +
  "inform inhale inject inner input insect inside intact into invest invite ion iron island issue " +
  "item ivory ivy jab jacket jaguar jam jar jaws jeans jelly jet jewel jiffy job jog join joke " +
  "jolly jolt jot joy judge juice juicy july jumbo jump jungle junior junk junky juror jury just " +
  "keen keep keg kept kid kilt kind king kit kite kitten kitty kiwi koala lab label ladder ladle " +
  "lady lair lake lamp lance land lapel laptop large lash last latch late later lava law lawn layer " +
  "leader leaf league learn leave left leg legal legend lemon lend length lens lent letter level " +
  "lever lid life lift light like lilac lily lime limit line link lint lion lip liquid list little " +
  "live lived lizard load local lock logic long loop loud lounge love loyal lucky lumber lunar " +
  "lunch lung lurch lure lurk luxury lying lyric magic magnet main major make maker malt mama " +
  "mammal man manage mango manual many map maple marble march margin marine market marry mash mask " +
  "mass master match mate math matrix matter meadow mean media melody melt member memory menu mercy " +
  "merge merit merry mesh method middle milk mimic mint minute mirror miss mix mixed mobile mocha " +
  "model modify moist moment monkey month moody moon mop moral more morse most mother motion motor " +
  "motto mount mouse mouth move movie mower much mud muffin mug mulch mule mull mummy mural muse " +
  "museum music musky must mute mutual myself myth nacho nail name nanny nap napkin narrow nation " +
  "nature navy near neat neck neon nerd nerve nest net never news next nice ninth noble noise " +
  "noodle normal north note notice novel now number nurse nut nutty oak oasis oat obey object " +
  "oblige obtain occur ocean off offer office often oil okay old olive omen omit once onion online " +
  "only ooze opal open opera oppose opt option oracle orange orbit order orient other otter ouch " +
  "ounce outer output oval oven over owl own owner oxygen oyster ozone pace pact paddle page pager " +
  "palace palm panda panel pants paper parade parent park parrot party pass pasta patch path patio " +
  "patrol pave payer peanut pearl pecan pen pencil penny people pep pepper perch perky perm permit " +
  "person pest pet petal piano picnic pig pigeon pilot pink pipe pitch place planet plank plant " +
  "plate play plaza plead please pledge plot pluck plug plunge plus poach pod poem poet pogo point " +
  "poise polar police polka polo pond pony pool poppy pork poser post potato pouch pound pout " +
  "powder power praise prank prefer press pretty price pride print prior prism prize probe prong " +
  "proof props proud prune pry public pug pull pulp pulse puma punk pupil puppy purity purr purse " +
  "push put putt quack quake query quick quiet quill quilt quit quiz quota quote rabbit race radar " +
  "radio raft rail rake rally ramp ranch random range rank rant rapid rare rate rather raven raw " +
  "razor reach react ready ream reason rebel recall recap recipe record reduce reform refuse region " +
  "relax relay relic relief rely remain remind remix remove render renew rent reopen repair repay " +
  "repeat repel reply report rerun rescue reset resist result retire return reveal review reward " +
  "rib ribbon rice rich ride ridge rigid rinse ripen ripple rise risk ritual rival river roast robe " +
  "robin robot robust rock rocket rogue romp roof rookie room rope rotate round rover royal rubber " +
  "ruby rug ruin rule run runny runway rural rush rust rut saddle sadly safe sage said salad salon " +
  "salsa salt salute same sample sand sandy santa satin sauce sauna save saved sax say scale scan " +
  "scare scarf scary scheme school scoff scold scoop scoot scope score scout scowl scrap screen " +
  "script scrub scuba scuff search season seat second secret sedan seed seek select self send " +
  "senior sense series serve set settle setup seven shack shade shadow shady shaft shaky shape " +
  "share sharp shed sheep sheet shelf shell shield shift shine shiny ship shirt shiver shock shop " +
  "shore short shout shove shown showy shred shrimp shrug shun shush shut shy sift silent silk " +
  "silly silo silver simple since sing sip siren sister six sixth size skate sketch skew ski skid " +
  "skier skill skin skip skirt skit sky slab slack slam slang slash slate slaw sled sleek sleep " +
  "sleet slept slice slick slide slim slimy sling slip slit slogan slot slow slug slurp slush small " +
  "smart smash smell smile smirk smog smooth snack snake snap snare snarl sneak sniff snore snout " +
  "snow snowy snub snuff soap soccer social sock soda soft solar solid solve song soon sort sound " +
  "soup source south space spare spark spawn speak speed spell spend spent spice spider spied spike " +
  "spill spin spiny spirit split spoil spoke spoof spool spoon sport spot spout spray spread spree " +
  "spring spur spy squad square squat squid stable stack staff stage stain stall stamp stand stank " +
  "stark start stash state stay steam steep stem step stereo stew stick still sting stir stock " +
  "stole stomp stone stony stood stool stoop stop storm stout stove straw stray street strike " +
  "strong strut stuck stud stuff stump stung stunt style submit subway such sudden suds sugar suit " +
  "sulk summer sunny sunset super supply sure surf surge survey sushi swab swamp swan swap swarm " +
  "sway sweep swell swept swift swim swing swipe swirl switch swoop swore syrup system table tacky " +
  "taco tag take talent talk tall talon tamer tape taper taps target tart task taste tasty tattoo " +
  "taxi teach tell ten tenant tennis tent term test text thank that thaw theme then theory they " +
  "thing think this thorn those three thrive throb throw thud thump thus tiara ticket tidal tidy " +
  "tiger tile tilt timber tint tiny tip tired title toast today token tomato tone tool tooth top " +
  "topaz topic topple torch toss total toward tower town toy trace track trade train trait trash " +
  "travel tray treat tree trek trend trial tribe trick trim trio trip trout truce truck true truly " +
  "trunk trust truth try tube tug tulip tumble tummy tuna tunnel turf turkey turtle tusk tutor tutu " +
  "tux tweak tweet twelve twenty twice twin twine twirl twist type unable uncle uncut under undo " +
  "unfair unfold unify union unit unlock untie until update upon upper urban urge usage use used " +
  "useful user usher usual utter vacant vague valid valley value valve van vanish vast vault vegan " +
  "velvet venue verb verse vest veto video view viral visa visit visor vital vivid vocal voice void " +
  "volt vote voter vowel wad wafer wage wagon wake walk wall wand want warm wash wasp watch water " +
  "wavy web west wet what wheat when whiff whoop wick wide widen width wife wifi wild will wilt win " +
  "wind wing wink winner wipe wire wired wiry wise wish wispy wok wolf woman wool woozy word work " +
  "worry worth woven yam yard year yeast yelp yield yodel yoga young youth yummy zebra zero zesty " +
  "zippy zone zoo zoom"
).split(" "));

#!/usr/bin/env python3
"""Build lib/lipi-names.json: the Lipi OS name kosh (नाम कोश).

A kiosk visitor types a name in Roman letters. Rules alone cannot know that "Krishna" is
कृष्ण and not क्रिश्ना, or that "Lakshmi" ends long; this list gives the usual Hindi spelling of
common given names and surnames from every part of India (and a few common elsewhere), and
lib/lipi-phonetic.js looks a word up here before it falls back to its rules.

Spelling follows modern standard Hindi: anusvara for a nasal before a consonant of its class
(आनंद, शांति, हेमंत), nukta in Perso-Arabic names (फ़ातिमा, ज़ोया). The kiosk always shows the
reading, so a visitor can correct it with the Hindi keyboard.

Each line below: Devanagari | Roman spellings, comma-separated | kind (f, m, s = surname, x = either)
Run:  python3 tools/build-lipi-names.py
"""
import json, os, re, sys, unicodedata

NAMES = """
आशा | asha | f
अनीता | anita, aneeta | f
अंजलि | anjali, anjalee | f
अंकिता | ankita | f
अनुष्का | anushka | f
अर्चना | archana | f
आरती | aarti, arti, aarthi | f
अदिति | aditi | f
अपर्णा | aparna | f
आराध्या | aaradhya, aradhya | f
अमृता | amrita, amruta | f
अनन्या | ananya | f
अवनी | avni, avani | f
भारती | bharti, bharati, bharathi | f
भावना | bhavna, bhavana | f
चंद्रिका | chandrika | f
चित्रा | chitra | f
दीपा | deepa | f
दीपिका | deepika, dipika | f
दिव्या | divya | f
दीक्षा | diksha, deeksha | f
दुर्गा | durga | f
गायत्री | gayatri, gayathri | f
गीता | geeta, gita, geetha | f
गौरी | gauri, gowri | f
हेमा | hema | f
हर्षिता | harshita | f
इंदिरा | indira | f
ईशा | isha, eesha | f
ईशिता | ishita | f
जया | jaya | f
ज्योति | jyoti, jyothi | f
काव्या | kavya | f
कविता | kavita, kavitha | f
कमला | kamala, kamla | f
करुणा | karuna | f
कल्पना | kalpana | f
कोमल | komal | f
कृतिका | kritika, krithika | f
लक्ष्मी | lakshmi, laxmi, lakshmee, lakshmy | f
लता | lata, latha | f
माधुरी | madhuri | f
मालती | malati, malathi | f
मानसी | mansi, manasi | f
मंजू | manju | f
मंजुला | manjula | f
मीना | meena | f
मीरा | meera, mira | f
मेघा | megha | f
मेघना | meghna, meghana | f
माया | maya | f
मोहिनी | mohini | f
नंदिनी | nandini | f
नेहा | neha | f
निशा | nisha | f
नीलम | neelam | f
नीता | neeta, nita | f
निर्मला | nirmala | f
पद्मा | padma | f
पल्लवी | pallavi | f
पारुल | parul | f
पार्वती | parvati, parvathi | f
पूजा | pooja, puja | f
पूनम | poonam | f
प्रिया | priya | f
प्रियंका | priyanka | f
प्रीति | preeti, priti | f
पुष्पा | pushpa | f
राधा | radha | f
रचना | rachna, rachana | f
रश्मि | rashmi | f
रेखा | rekha | f
रेणु | renu | f
रीता | rita, reeta | f
रिया | riya, ria | f
ऋचा | richa | f
ऋतु | ritu | f
रुचि | ruchi | f
रूपा | roopa, rupa | f
सान्वी | saanvi, sanvi | f
सरस्वती | saraswati, saraswathi | f
सरिता | sarita | f
सविता | savita, savitha | f
सीता | sita, seeta, seetha | f
शालिनी | shalini | f
शांति | shanti, shanthi | f
शिल्पा | shilpa | f
शोभा | shobha | f
श्रद्धा | shraddha | f
श्रुति | shruti, shruthi | f
श्वेता | shweta, sweta, shwetha | f
सिमरन | simran | f
स्मिता | smita | f
स्नेहा | sneha | f
सोनिया | sonia, soniya | f
सृष्टि | srishti, shrishti | f
सुधा | sudha | f
सुमन | suman | x
सुनीता | sunita, sunitha | f
सुषमा | sushma, sushama | f
स्वाति | swati, swathi | f
तान्या | tanya | f
तारा | tara | f
तृप्ति | tripti, trupti | f
उमा | uma | f
उषा | usha | f
वंदना | vandana | f
वर्षा | varsha | f
विद्या | vidya | f
विजया | vijaya | f
यमुना | yamuna | f
आयशा | ayesha, aisha | f
फ़ातिमा | fatima, fathima | f
मरियम | mariam, maryam | f
नसरीन | nasreen | f
नूर | noor | x
सायरा | saira, sayra | f
सलमा | salma | f
सना | sana | f
शबाना | shabana | f
ज़ैनब | zainab | f
ज़ोया | zoya | f
जसप्रीत | jaspreet | x
हरप्रीत | harpreet | x
गुरप्रीत | gurpreet | x
मनप्रीत | manpreet | x
मारिया | maria | f
मेरी | mary | f
सारा | sara, sarah | f
एलिज़ाबेथ | elizabeth | f
अभिषेक | abhishek | m
आदित्य | aditya | m
अजय | ajay | m
अक्षय | akshay | m
आकाश | akash, aakash | m
अमन | aman | m
अमित | amit | m
आनंद | anand | m
अनिल | anil | m
अंकित | ankit | m
अनुज | anuj | m
अनुराग | anurag | m
अर्जुन | arjun | m
अरुण | arun | m
अशोक | ashok, ashoka, asoka | m
अविनाश | avinash | m
बलराम | balram | m
बालाजी | balaji | m
भरत | bharat | m
भास्कर | bhaskar | m
बुद्ध | buddha | m
चाणक्य | chanakya | m
चंद्रशेखर | chandrashekhar, chandrasekhar | m
चेतन | chetan | m
दीपक | deepak | m
देव | dev | m
देवेंद्र | devendra | m
धर्मेंद्र | dharmendra | m
दिनेश | dinesh | m
गणेश | ganesh | m
गौरव | gaurav, gourav | m
गोकुल | gokul | m
गोपाल | gopal | m
गोविंद | govind, gobind | m
हरि | hari | m
हर्ष | harsh | m
हेमंत | hemant, hemanth | m
हितेश | hitesh | m
ईश्वर | ishwar, eshwar | m
जगदीश | jagdish | m
जयंत | jayant | m
करण | karan | m
कार्तिक | kartik, karthik | m
केशव | keshav | m
किशोर | kishore, kishor | m
कृष्ण | krishna, krishn, krisna | m
कृष्णन | krishnan | m
कुणाल | kunal | m
लक्ष्मण | laxman, lakshman | m
महावीर | mahavir, mahaveer | m
महेश | mahesh | m
मनीष | manish | m
मनोज | manoj | m
मोहन | mohan | m
मुकेश | mukesh | m
मुरुगन | murugan | m
नरेंद्र | narendra | m
नवीन | naveen, navin | m
निखिल | nikhil | m
नितिन | nitin | m
ओम | om | m
पंकज | pankaj | m
पाणिनि | panini | m
प्रदीप | pradeep, pradip | m
प्रकाश | prakash | m
प्रमोद | pramod | m
प्रशांत | prashant, prashanth | m
प्रवीण | praveen, pravin | m
रघु | raghu | m
राहुल | rahul | m
राजेश | rajesh | m
राजीव | rajiv, rajeev | m
राम | ram, rama | m
रमेश | ramesh | m
रवि | ravi | m
रोहित | rohit | m
संदीप | sandeep, sandip | m
संजय | sanjay | m
संतोष | santosh | m
सत्यम | satyam | m
सौरभ | saurabh, sourabh | m
शंकर | shankar | m
शिव | shiv, shiva | m
श्याम | shyam | m
सिद्धार्थ | siddharth, siddhartha | m
श्रीनिवास | srinivas, shrinivas, sreenivas | m
सुब्रमण्यम | subramaniam, subramanyam, subramanian | m
सुनील | sunil | m
सूरज | suraj, sooraj | m
सुरेश | suresh | m
सेंथिल | senthil | m
तरुण | tarun | m
उमेश | umesh | m
वेंकटेश | venkatesh | m
विजय | vijay | m
विकास | vikas | m
विनोद | vinod | m
विशाल | vishal | m
विष्णु | vishnu | m
विवेक | vivek | m
यश | yash | m
योगेश | yogesh | m
आमिर | aamir, amir | m
अहमद | ahmed, ahmad | m
अली | ali | m
अर्शद | arshad | m
फ़ैज़ | faiz | m
हसन | hasan, hassan | m
हुसैन | hussain, husain | m
इमरान | imran | m
इरफ़ान | irfan | m
करीम | karim, kareem | m
मोहम्मद | mohammad, mohammed, muhammad, mohd | m
रहमान | rahman, rehman | m
सलमान | salman | m
यूसुफ़ | yusuf, yousuf | m
ज़ाकिर | zakir | m
अमरजीत | amarjeet, amarjit | x
बलविंदर | balwinder | m
गुरमीत | gurmeet | x
हरजीत | harjeet, harjit | x
जसवंत | jaswant | m
मनजीत | manjeet, manjit | x
सुखविंदर | sukhwinder, sukhvinder | m
डेविड | david | m
जेम्स | james | m
जॉन | john | m
जोसेफ़ | joseph | m
माइकल | michael | m
पॉल | paul | m
पीटर | peter | m
थॉमस | thomas | x
मैथ्यू | mathew, matthew | m
अग्रवाल | agarwal, aggarwal, agrawal | s
अंसारी | ansari | s
अरोड़ा | arora | s
बनर्जी | banerjee | s
बंसल | bansal | s
भाटिया | bhatia | s
भट्ट | bhatt, bhat | s
बोस | bose | s
चक्रवर्ती | chakraborty, chakravarty | s
चटर्जी | chatterjee | s
चौधरी | chaudhary, choudhary, chowdhury | s
चौहान | chauhan | s
चोपड़ा | chopra | s
दास | das | s
दत्ता | datta, dutta | s
देशपांडे | deshpande | s
ढिल्लों | dhillon | s
दीक्षित | dixit, dikshit | s
दुबे | dubey, dube | s
फ़र्नांडिस | fernandes, fernandez | s
गायकवाड़ | gaikwad | s
घोष | ghosh | s
गिल | gill | s
गोयल | goyal | s
ग्रेवाल | grewal | s
गुप्ता | gupta | s
अय्यर | iyer | s
अयंगर | iyengar | s
जाधव | jadhav | s
जैन | jain | s
झा | jha | s
जोशी | joshi | s
कपूर | kapoor | s
कौर | kaur | s
खन्ना | khanna | s
ख़ान | khan | s
कुलकर्णी | kulkarni | s
कुमार | kumar | s
कुमारी | kumari | s
मल्होत्रा | malhotra | s
मलिक | malik | s
मेहता | mehta | s
मेनन | menon | s
मिश्रा | mishra | s
मित्तल | mittal | s
मुखर्जी | mukherjee | s
नायडू | naidu | s
नायर | nair | s
पांडे | pandey, pande | s
पंडित | pandit | s
पटेल | patel | s
पाटिल | patil | s
परेरा | pereira | s
पिल्लई | pillai | s
प्रसाद | prasad | s
क़ुरैशी | qureshi | s
राजपूत | rajput | s
राव | rao | s
राठौर | rathore | s
राठौड़ | rathod | s
रेड्डी | reddy | s
रॉय | roy | s
संधू | sandhu | s
सक्सेना | saxena | s
सेन | sen | s
सेठी | sethi | s
शाह | shah | s
शेख़ | shaikh, sheikh | s
शर्मा | sharma | s
शुक्ला | shukla | s
सिंह | singh | s
सिन्हा | sinha | s
श्रीवास्तव | srivastava, shrivastava | s
सैयद | syed, sayed | s
ठाकुर | thakur | s
तिवारी | tiwari | s
त्रिपाठी | tripathi | s
त्यागी | tyagi | s
वर्मा | verma | s
यादव | yadav | s
"""


def build():
    names, seen = [], {}
    for n, line in enumerate(NAMES.strip().splitlines(), 1):
        deva, roman, kind = [p.strip() for p in line.split('|')]
        deva = unicodedata.normalize('NFC', deva)
        keys = [r.strip().lower() for r in roman.split(',') if r.strip()]
        for k in keys:
            if not re.fullmatch(r'[a-z]+', k):
                sys.exit(f'line {n}: "{k}" must be plain Latin letters')
            if k in seen and seen[k] != deva:
                sys.exit(f'line {n}: "{k}" is both {seen[k]} and {deva}')
            seen[k] = deva
        if kind not in ('f', 'm', 's', 'x'):
            sys.exit(f'line {n}: kind must be f, m, s or x')
        names.append({'deva': deva, 'roman': keys, 'kind': kind})
    return names


if __name__ == '__main__':
    names = build()
    out = {
        'format': 'maataa.lipi-names.v1',
        'about': 'Usual Hindi spellings of common names, for Roman input at the kiosk. Modern standard Hindi: anusvara before a consonant of its class, nukta in Perso-Arabic names. Built by tools/build-lipi-names.py.',
        'kinds': {'f': 'given name (usually female)', 'm': 'given name (usually male)', 'x': 'given name (any)', 's': 'surname'},
        'names': names,
    }
    path = os.path.join(os.path.dirname(__file__), '..', 'lib', 'lipi-names.json')
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=0)
        f.write('\n')
    print(len(names), 'names,', sum(len(x['roman']) for x in names), 'spellings')

/**
 * Centralized 5-language UI translations for Kalpana (Chat Widget + Ask AI Page).
 * Languages: English (en), Tamil (ta), Hindi (hi), Telugu (te), Kannada (kn).
 */

export const KALPANA_TRANSLATIONS = {
  en: {
    welcome:
      "Hi! Welcome to ReviewIntel. I'm Kalpana. How can I help you understand restaurant reviews today?",
    greetingWithName: (name) => `Hi ${name}! How can I help you with your restaurant today?`,
    greetingAnon: "Hi! I'm Kalpana. How can I help you with your restaurant today?",
    subtitle: 'AI Restaurant Review Assistant',
    placeholder: 'Ask Kalpana about reviews...',
    analyzing: 'Analyzing reviews...',
    listening: 'Listening...',
    listenLabel: 'Listen',
    testVoiceLabel: 'Test Voice',
    voiceMissingHint:
      'No browser voice is installed for English. On Windows/Chrome, add an English voice in System Settings -> Speech, or read the full reply above.',
    errorGeneric: 'Something went wrong while fetching insights. Please try again in a moment.',
    emptyData: 'Not enough data available yet for this question.',
    noSpeechHint: 'Could not hear clearly. Please try speaking again or type your question.',
    ownerQuickHeading: 'Owner Quick Questions',
    loginHelpHeading: 'Login & Backend Help',
    quickActions: {
      guidance: 'Owner Action Plan',
      insights: 'View Restaurant Insights',
      analyze: 'Analyze Reviews',
      sentiment: 'Customer Sentiment',
      compare: 'Restaurant Comparison',
      ask: 'Ask a Question',
    },
    ownerQuestions: {
      improve_today: 'What should I improve today?',
      top_complaints: 'What are the top complaints?',
      rating_summary: 'Summarize rating & sentiment',
      competitor_check: 'How do we compare to peers?',
    },
  },
  ta: {
    welcome:
      'வணக்கம்! ReviewIntel-க்கு நல்வரவு. நான் கல்பனா. இன்று உங்கள் உணவக மதிப்புரைகளைப் புரிந்துகொள்ள எப்படி உதவட்டும்?',
    greetingWithName: (name) => `வணக்கம் ${name}! இன்று உங்கள் உணவகத்திற்கு நான் எப்படி உதவலாம்?`,
    greetingAnon: 'வணக்கம்! நான் கல்பனா. இன்று உங்கள் உணவகத்திற்கு எப்படி உதவலாம்?',
    subtitle: 'AI உணவக மதிப்புரை உதவியாளர்',
    placeholder: 'மதிப்புரைகளைப் பற்றி கல்பனாவிடம் கேளுங்கள்...',
    analyzing: 'மதிப்புரைகளை பகுப்பாய்வு செய்கிறேன்...',
    listening: 'கேட்கிறேன்...',
    listenLabel: 'கேளுங்கள்',
    testVoiceLabel: 'குரல் சோதனை',
    voiceMissingHint:
      'இந்த உலாவியில் தமிழ் குரல் நிறுவப்படவில்லை. Windows/Chrome அமைப்புகளில் (Speech) தமிழ் குரலைச் சேர்க்கவும் அல்லது மேலே உள்ள பதிலைப் படிக்கவும்.',
    errorGeneric: 'தகவலைப் பெறுவதில் சிறிய சிக்கல். சிறிது நேரம் கழித்து மீண்டும் முயற்சிக்கவும்.',
    emptyData: 'இந்தக் கேள்விக்கு போதுமான தரவு இன்னும் இல்லை.',
    noSpeechHint: 'தெளிவாகக் கேட்கவில்லை. மீண்டும் பேசவும் அல்லது தட்டச்சு செய்யவும்.',
    ownerQuickHeading: 'உரிமையாளர் விரைவு கேள்விகள்',
    loginHelpHeading: 'உள்நுழைவு & கணினி உதவி',
    quickActions: {
      guidance: 'உரிமையாளர் செயல் திட்டம்',
      insights: 'உணவக நுண்ணறிவுகள்',
      analyze: 'மதிப்புரை பகுப்பாய்வு',
      sentiment: 'வாடிக்கையாளர் உணர்வு',
      compare: 'உணவக ஒப்பீடு',
      ask: 'கேள்வி கேளுங்கள்',
    },
    ownerQuestions: {
      improve_today: 'இன்று நான் எதை மேம்படுத்த வேண்டும்?',
      top_complaints: 'முக்கிய புகார்கள் என்ன?',
      rating_summary: 'மதிப்பீடு & உணர்வு சுருக்கம்',
      competitor_check: 'போட்டியாளர்களுடன் ஒப்பீடு',
    },
  },
  hi: {
    welcome:
      'नमस्ते! ReviewIntel में आपका स्वागत है। मैं कल्पना हूँ। आज आपके रेस्टोरेंट के रिव्यू समझने में मैं कैसे मदद करूँ?',
    greetingWithName: (name) => `नमस्ते ${name}! आज मैं आपके रेस्टोरेंट के लिए क्या मदद कर सकती हूँ?`,
    greetingAnon: 'नमस्ते! मैं कल्पना हूँ। आज आपके रेस्टोरेंट के लिए मैं क्या मदद कर सकती हूँ?',
    subtitle: 'AI रेस्टोरेंट रिव्यू सहायक',
    placeholder: 'कल्पना से रिव्यू के बारे में पूछें...',
    analyzing: 'रिव्यू का विश्लेषण हो रहा है...',
    listening: 'सुन रही हूँ...',
    listenLabel: 'सुनें',
    testVoiceLabel: 'आवाज़ जाँचें',
    voiceMissingHint:
      'इस ब्राउज़र में हिन्दी आवाज़ इंस्टॉल नहीं है। Windows/Chrome की Speech सेटिंग्स में हिन्दी वॉइस जोड़ें या ऊपर लिखा जवाब पढ़ें।',
    errorGeneric: 'जानकारी लाने में थोड़ी समस्या आई। कृपया कुछ देर बाद फिर कोशिश करें।',
    emptyData: 'इस सवाल के लिए अभी पर्याप्त डेटा उपलब्ध नहीं है।',
    noSpeechHint: 'आवाज़ स्पष्ट नहीं मिली। कृपया फिर से बोलें या टाइप करें।',
    ownerQuickHeading: 'मालिक के त्वरित प्रश्न',
    loginHelpHeading: 'लॉगिन और बैकएंड मदद',
    quickActions: {
      guidance: 'मालिक कार्य योजना',
      insights: 'रेस्टोरेंट इनसाइट्स देखें',
      analyze: 'रिव्यू विश्लेषण',
      sentiment: 'ग्राहक भावना',
      compare: 'रेस्टोरेंट तुलना',
      ask: 'सवाल पूछें',
    },
    ownerQuestions: {
      improve_today: 'आज मुझे क्या सुधारना चाहिए?',
      top_complaints: 'मुख्य शिकायतें क्या हैं?',
      rating_summary: 'रेटिंग और भावना सारांश',
      competitor_check: 'प्रतिस्पर्धियों से तुलना',
    },
  },
  te: {
    welcome:
      'నమస్కారం! ReviewIntel కు స్వాగతం. నేను కల్పన. ఈరోజు మీ రెస్టారెంట్ రివ్యూలను అర్థం చేసుకోవడానికి ఎలా సహాయం చేయగలను?',
    greetingWithName: (name) => `నమస్కారం ${name}! ఈరోజు మీ రెస్టారెంట్ కోసం నేను ఎలా సహాయం చేయను?`,
    greetingAnon: 'నమస్కారం! నేను కల్పన. ఈరోజు మీ రెస్టారెంట్ కోసం నేను ఎలా సహాయం చేయను?',
    subtitle: 'AI రెస్టారెంట్ రివ్యూ సహాయకురాలు',
    placeholder: 'రివ్యూల గురించి కల్పనను అడగండి...',
    analyzing: 'రివ్యూలను విశ్లేషిస్తున్నాను...',
    listening: 'వింటున్నాను...',
    listenLabel: 'వినండి',
    testVoiceLabel: 'వాయిస్ పరీక్ష',
    voiceMissingHint:
      'ఈ బ్రౌజర్‌లో తెలుగు వాయిస్ ఇన్‌స్టాల్ కాలేదు. Windows/Chrome Speech సెట్టింగ్స్‌లో తెలుగు వాయిస్ జోడించండి లేదా పై సమాధానాన్ని చదవండి.',
    errorGeneric: 'సమాచారం తీసుకురావడంలో చిన్న సమస్య వచ్చింది. దయచేసి మళ్లీ ప్రయత్నించండి.',
    emptyData: 'ఈ ప్రశ్నకు ఇంకా తగినంత డేటా అందుబాటులో లేదు.',
    noSpeechHint: 'స్పష్టంగా వినిపించలేదు. దయచేసి మళ్లీ మాట్లాడండి లేదా టైప్ చేయండి.',
    ownerQuickHeading: 'యజమాని త్వరిత ప్రశ్నలు',
    loginHelpHeading: 'లాగిన్ & బ్యాకెండ్ సహాయం',
    quickActions: {
      guidance: 'యజమాని కార్యాచరణ ప్రణాళిక',
      insights: 'రెస్టారెంట్ ఇన్‌సైట్స్',
      analyze: 'రివ్యూ విశ్లేషణ',
      sentiment: 'కస్టమర్ సెంటిమెంట్',
      compare: 'రెస్టారెంట్ పోలిక',
      ask: 'ప్రశ్న అడగండి',
    },
    ownerQuestions: {
      improve_today: 'ఈరోజు నేను ఏమి మెరుగుపరచాలి?',
      top_complaints: 'ప్రధాన ఫిర్యాదులు ఏమిటి?',
      rating_summary: 'రేటింగ్ & సెంటిమెంట్ సారాంశం',
      competitor_check: 'పోటీదారులతో పోలిక',
    },
  },
  kn: {
    welcome:
      'ನಮಸ್ಕಾರ! ReviewIntel ಗೆ ಸ್ವಾಗತ. ನಾನು ಕಲ್ಪನಾ. ಇಂದು ನಿಮ್ಮ ರೆಸ್ಟೋರೆಂಟ್ ವಿಮರ್ಶೆಗಳನ್ನು ಅರ್ಥಮಾಡಿಕೊಳ್ಳಲು ನಾನು ಹೇಗೆ ಸಹಾಯ ಮಾಡಲಿ?',
    greetingWithName: (name) => `ನಮಸ್ಕಾರ ${name}! ನಿಮ್ಮ ರೆಸ್ಟೋರೆಂಟ್ ಬಗ್ಗೆ ನಾನು ಹೇಗೆ ಸಹಾಯ ಮಾಡಲಿ?`,
    greetingAnon: 'ನಮಸ್ಕಾರ! ನಾನು ಕಲ್ಪನಾ. ನಿಮ್ಮ ರೆಸ್ಟೋರೆಂಟ್ ಬಗ್ಗೆ ನಾನು ಹೇಗೆ ಸಹಾಯ ಮಾಡಲಿ?',
    subtitle: 'AI ರೆಸ್ಟೋರೆಂಟ್ ವಿಮರ್ಶೆ ಸಹಾಯಕಿ',
    placeholder: 'ವಿಮರ್ಶೆಗಳ ಬಗ್ಗೆ ಕಲ್ಪನಾಳನ್ನು ಕೇಳಿ...',
    analyzing: 'ವಿಮರ್ಶೆಗಳನ್ನು ವಿಶ್ಲೇಷಿಸಲಾಗುತ್ತಿದೆ...',
    listening: 'ಕೇಳಿಸಿಕೊಳ್ಳುತ್ತಿದ್ದೇನೆ...',
    listenLabel: 'ಕೇಳಿ',
    testVoiceLabel: 'ಧ್ವನಿ ಪರೀಕ್ಷಿಸಿ',
    voiceMissingHint:
      'ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಕನ್ನಡ ಧ್ವನಿ ಲಭ್ಯವಿಲ್ಲ. Windows/Chrome Speech ಸೆಟ್ಟಿಂಗ್‌ಗಳಲ್ಲಿ ಕನ್ನಡ ಧ್ವನಿ ಸೇರಿಸಿ ಅಥವಾ ಮೇಲಿನ ಉತ್ತರವನ್ನು ಓದಿ.',
    errorGeneric: 'ಮಾಹಿತಿಯನ್ನು ಪಡೆಯುವಲ್ಲಿ ತೊಂದರೆಯಾಗಿದೆ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    emptyData: 'ಈ ಪ್ರಶ್ನೆಗೆ ಸಾಕಷ್ಟು ಡೇಟಾ ಇನ್ನೂ ಲಭ್ಯವಿಲ್ಲ.',
    noSpeechHint: 'ಸ್ಪಷ್ಟವಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಮಾತನಾಡಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ.',
    ownerQuickHeading: 'ಮಾಲೀಕರ ತ್ವರಿತ ಪ್ರಶ್ನೆಗಳು',
    loginHelpHeading: 'ಲಾಗಿನ್ ಮತ್ತು ಬ್ಯಾಕೆಂಡ್ ಸಹಾಯ',
    quickActions: {
      guidance: 'ಮಾಲೀಕರ ಕಾರ್ಯ ಯೋಜನೆ',
      insights: 'ರೆಸ್ಟೋರೆಂಟ್ ಒಳನೋಟ',
      analyze: 'ವಿಮರ್ಶೆ ವಿಶ್ಲೇಷಣೆ',
      sentiment: 'ಗ್ರಾಹಕರ ಭಾವನೆ',
      compare: 'ರೆಸ್ಟೋರೆಂಟ್ ಹೋಲಿಕೆ',
      ask: 'ಪ್ರಶ್ನೆ ಕೇಳಿ',
    },
    ownerQuestions: {
      improve_today: 'ಇಂದು ನಾನು ಏನನ್ನು ಸುಧಾರಿಸಬೇಕು?',
      top_complaints: 'ಪ್ರಮುಖ ದೂರುಗಳು ಯಾವುವು?',
      rating_summary: 'ರೇಟಿಂಗ್ ಮತ್ತು ಭಾವನೆ ಸಾರಾಂಶ',
      competitor_check: 'ಪ್ರತಿಸ್ಪರ್ಧಿಗಳೊಂದಿಗೆ ಹೋಲಿಕೆ',
    },
  },
};

export function getKalpanaStrings(lang = 'en') {
  return KALPANA_TRANSLATIONS[lang] || KALPANA_TRANSLATIONS.en;
}

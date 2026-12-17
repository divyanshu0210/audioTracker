// Single source of truth for the Sadhana form and its reports.
export const SADHANA_FIELDS = [
  {key: 'wakebefore', label: 'WakeUp before 4am', type: 'yesNo', icon: 'wb-sunny'},
  {key: 'fullMorningProgram', label: 'Full Morning Program', type: 'yesNo', icon: 'groups'},
  {key: 'chantingRounds', label: 'Chanting rounds', type: 'text', numeric: 'integer', placeholder: 'e.g. 16', suffix: 'rounds', icon: 'self-improvement', averagePerDay: true},
  {key: 'japaCompletebefore', label: 'Japa before 10am', type: 'yesNo', icon: 'schedule'},
  {key: 'mangalArati', label: 'Mangal Arati', type: 'yesNo', icon: 'flare'},
  {key: 'morningClass', label: 'Morning Class', type: 'yesNo', icon: 'hearing'},
  {key: 'yoga', label: 'Yoga', type: 'yesNo', icon: 'monitor-heart'},
  {key: 'bookReading', label: 'SP Books Pathan', type: 'text', numeric: 'decimal', placeholder: 'e.g. 1.5', suffix: 'hours', icon: 'menu-book'},
  {key: 'personalHearing', label: 'Personal Hearing', type: 'text', numeric: 'decimal', placeholder: 'e.g. 1.5', suffix: 'hours', icon: 'headphones'},
  {key: 'studyHours', label: 'Study', type: 'text', numeric: 'decimal', placeholder: 'e.g. 1.5', suffix: 'hours', icon: 'book'},
  {key: 'sevaHours', label: 'Seva', type: 'text', numeric: 'decimal', placeholder: 'e.g. 2', suffix: 'hours', icon: 'favorite'},
  {key: 'sleepbefore', label: 'Sleep before 10pm', type: 'yesNo', icon: 'bedtime'},
  {key: 'notes', label: 'Notes', type: 'text', required: false, placeholder: 'Add a note', multiline: true, icon: 'notes'},
];

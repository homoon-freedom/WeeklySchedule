const DEFAULT_ENGINEERS = [];

const ROLE_LIST = ["Operation", "Sales"];
const BL_LIST = ["M&PC", "PP&F", "M&M"];
const TEAM_LIST = ["Drive", "Automation", "Common"];
const LEAVE_OPTIONS = [
  "Annual Leave", "Annual Leave(AM)", "Annual Leave(PM)",
  "Replacement Leave", "Replacement Leave(AM)", "Replacement Leave(PM)",
  "Other Leave"
];
const HOLIDAYS_2027 = {
  "2026-12-25": "성탄절",
  "2027-01-01": "신정",
  "2027-02-06": "설날 연휴",
  "2027-02-07": "설날",
  "2027-02-08": "설날 연휴",
  "2027-03-01": "삼일절",
  "2027-05-05": "어린이날",
  "2027-06-06": "현충일",
  "2027-08-15": "광복절",
  "2027-09-14": "추석 연휴",
  "2027-09-15": "추석",
  "2027-09-16": "추석 연휴",
  "2027-10-03": "개천절",
  "2027-10-09": "한글날",
  "2027-12-25": "성탄절"
};

const DB_NAME = "KR_IAPI_SCHEDULE_DB";
const STORE_WEEKS = "weeks";
const STORE_META = "meta";
const ZOOM_KEY = "KR_IAPI_ZOOM_SCALE";
const JSON_SUBFOLDER = "Json";
const SB_CONF_KEY = "KR_IAPI_SB_CONF";

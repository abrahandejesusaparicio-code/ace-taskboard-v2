// Every Moodle function this product may call. The transports (the Rust bridge and the
// development route) refuse anything else, so no bug in the interface can write to
// Moodle: the only calls that send something are the ones to answer a survey and the ones to
// hand in an assignment. Each kind travels on its own path, started by an explicit click.
//
// src-tauri/src/net.rs keeps the same lists; lib/moodle/moodle.test.ts compares them.

export const READ_FUNCTIONS = [
  "core_webservice_get_site_info",
  "core_enrol_get_users_courses",
  "core_calendar_get_action_events_by_timesort",
  "core_completion_get_activities_completion_status",
  "gradereport_user_get_grade_items",
  "mod_assign_get_assignments",
  "mod_assign_get_submission_status",
  "mod_quiz_get_quizzes_by_courses",
  "mod_quiz_get_user_attempts",
  "mod_feedback_get_feedbacks_by_courses",
  "mod_feedback_get_feedback_access_information",
] as const;

export const SURVEY_FUNCTIONS = ["mod_feedback_launch_feedback", "mod_feedback_get_page_items", "mod_feedback_process_page"] as const;

/** lib/moodle/handIn.ts is the only one that uses them. */
export const SUBMIT_FUNCTIONS = ["mod_assign_save_submission", "mod_assign_submit_for_grading"] as const;

export const isRead = (fn: unknown): boolean => typeof fn === "string" && (READ_FUNCTIONS as readonly string[]).includes(fn);
export const isSurvey = (fn: unknown): boolean => typeof fn === "string" && (SURVEY_FUNCTIONS as readonly string[]).includes(fn);
export const isSubmit = (fn: unknown): boolean => typeof fn === "string" && (SUBMIT_FUNCTIONS as readonly string[]).includes(fn);

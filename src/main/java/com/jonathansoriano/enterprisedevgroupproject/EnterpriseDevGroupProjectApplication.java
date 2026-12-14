
package com.jonathansoriano.enterprisedevgroupproject;

import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.core.env.Environment;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class EnterpriseDevGroupProjectApplication implements CommandLineRunner {

    // The profiles actually in use, including one chosen by spring.profiles.default,
    // which spring.profiles.active does not report.
    @org.springframework.beans.factory.annotation.Autowired
    private Environment environment;

    public static void main(String[] args) {
        SpringApplication.run(EnterpriseDevGroupProjectApplication.class, args);
    }

    /**
     * Executes logic after the application starts and prints the active Spring profile.
     *
     * @param args command-line arguments passed to the application at startup
     */
    @Override
    public void run(String... args) {
        String[] active = environment.getActiveProfiles();

        System.out.println("Active Profile: " + String.join(", ",
                active.length > 0 ? active : environment.getDefaultProfiles()));
    }
}

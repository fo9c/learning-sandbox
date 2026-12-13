FROM maven:3.9.11-eclipse-temurin-21 AS build
WORKDIR /workspace
COPY pom.xml ./
COPY src ./src
RUN --mount=type=cache,target=/root/.m2 mvn -B clean package -DskipTests

FROM eclipse-temurin:21-jre
WORKDIR /app
RUN useradd --system --uid 10001 academy
COPY --from=build /workspace/target/liyu-academy-backend-*.jar app.jar
USER academy
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
